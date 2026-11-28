#!/usr/bin/env node
// MCP server (stdio) cho LumReels: Claude Desktop / Claude Code / Codex CLI gọi trực tiếp.
// Dùng chung generator/jobs.mjs với CLI và REST — không nhân đôi logic.
// stdout là kênh giao thức MCP: mọi log phải ra stderr.
console.log = (...a) => console.error(...a);

import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import {
  ROOT, MAX_DURATION_S, MAX_BATCH, loadCatalog, templateName, hasGuidance, guidancePath, createJob, createJobs, runJob, renderJob, previewJob, submitScene,
  readJob, listJobs, readLog, jobPaths, jobDir, resolveMode, jobActive,
} from '../generator/jobs.mjs';
import { rewriteScript } from '../generator/rewrite.mjs';
import { reAudio, listVersions, saveAudioSpec } from '../generator/audio-job.mjs';
import { MUSIC_STYLES } from '../engine/audio/music.mjs';
import { audioOptions } from '../engine/audio/prefs.mjs';
import { createEdit, editView, editStyles, editReady, readEditJob, ID_RE as EDIT_ID_RE } from '../edit/jobs.mjs';

const audioSchema = z.object({
  music: z.string().optional().describe(`auto | none | ${MUSIC_STYLES.join(' | ')}`),
  voice: z.string().optional().describe('auto | none | tên giọng (xem set_audio / audio-options), vd "Hải Đăng", "Trúc Ly", "edge:vi-VN-HoaiMyNeural"; tiếng Anh: "af_heart", "am_michael", "bf_emma", "edge:en-US-AvaMultilingualNeural". auto = đoán ngôn ngữ từ nội dung'),
  sfx: z.boolean().optional(),
});

const AUTHORING = path.join(ROOT, 'engine', 'AUTHORING.md');
const text = (t) => ({ type: 'text', text: t });
const json = (o) => text(JSON.stringify(o, null, 2));
const fail = (msg) => ({ isError: true, content: [text(msg)] });

function jobSummary(j) {
  if (!j) return null;
  const p = jobPaths(j.id);
  return {
    jobId: j.id, status: j.status, templateId: j.templateId, templateTitle: templateName(j.templateId) || j.templateTitle, mode: j.mode, engine: j.engine,
    runAt: j.runAt || null, error: j.error || null, content: j.content.slice(0, 200), createdAt: j.createdAt, updatedAt: j.updatedAt,
    output: j.output || null, audio: j.audio || null, audioStatus: j.audioStatus || null, audioError: j.audioError || null, usage: j.usage ? { costUSD: j.usage.costUSD, inputTokens: j.usage.inputTokens, outputTokens: j.usage.outputTokens } : null,
    files: { mp4: fs.existsSync(p.mp4) ? p.mp4 : null, preview: fs.existsSync(p.preview) ? p.preview : null, scene: p.sceneHtml },
  };
}
/** Chạy `node cli.mjs <args>` ở tiến trình TÁCH RIÊNG: client MCP đóng thì render vẫn chạy tiếp. */
function spawnDetached(args) {
  const p = spawn(process.execPath, [path.join(ROOT, 'cli.mjs'), ...args], { cwd: ROOT, detached: true, stdio: 'ignore', windowsHide: true, env: process.env });
  p.unref();
}
/** Chờ job rời các trạng thái đang chạy, tối đa ms. Trả job (có thể vẫn đang chạy nếu quá giờ). */
async function waitJob(id, ms, startStatus) {
  const t0 = Date.now();
  await new Promise((r) => setTimeout(r, 1500));
  for (;;) {
    const j = readJob(id);
    if (j && ['done', 'error', 'waiting_agent'].includes(j.status) && (j.updatedAt || '') > startStatus) return j;
    if (Date.now() - t0 > ms) return j;
    await new Promise((r) => setTimeout(r, 1000));
  }
}

const previews = new Map(); // jobId → Promise preview đang chạy
const server = new McpServer({ name: 'lumreels', version: '0.2.0' });

server.registerTool('list_templates', {
  title: 'Danh sách mẫu video',
  description: 'Liệt kê mẫu video dọc 9:16 (id, tên, nhóm, mô tả ngắn, độ khó 1–5, kỹ thuật). Lọc theo nhóm (faceless|ads|multi-style|viet-nam) hoặc từ khoá.',
  inputSchema: { category: z.enum(['faceless', 'ads', 'multi-style', 'viet-nam']).optional(), query: z.string().max(100).optional() },
}, async ({ category, query }) => {
  const q = (query || '').toLowerCase();
  const list = loadCatalog()
    .filter((t) => (!category || t.category === category) && (!q || `${t.id} ${t.name} ${t.genre} ${t.blurb || ''}`.toLowerCase().includes(q)))
    .map((t) => ({ id: t.id, name: t.name, category: t.category, genre: t.genre, desc: t.blurb || '', ready: hasGuidance(t.id),
      difficulty: t.difficulty, technique: t.technique, narration: t.narration }));
  return { content: [json({ count: list.length, templates: list })] };
});

server.registerTool('get_template', {
  title: 'Guidance của 1 mẫu',
  description: 'Trả guidance đầy đủ của mẫu (phong cách, ô nội dung, dòng thời gian, Tự kiểm) + contract AUTHORING để agent tự viết cảnh HTML.',
  inputSchema: { id: z.string().regex(/^\d{1,3}$/) },
}, async ({ id }) => {
  const tid = id.padStart(3, '0');
  if (!hasGuidance(tid)) return fail(`Mẫu ${tid} không có hoặc chưa có guidance`);
  return { content: [text(`# GUIDANCE mẫu ${tid}\n\n${fs.readFileSync(guidancePath(tid), 'utf8')}\n\n---\n# AUTHORING (contract viết cảnh)\n\n${fs.readFileSync(AUTHORING, 'utf8')}`)] };
});

/** Job vừa tạo (1 mẫu) → nội dung trả về cho client MCP. withPrompt=false: không kèm PROMPT (dùng khi tạo nhiều job). */
async function startForMcp(job, mode, withPrompt = true) {
  const p = jobPaths(job.id);
  if (job.status === 'scheduled') {
    const note = 'Sẽ chạy khi tới giờ nếu server app đang bật (npm start) hoặc Task Scheduler gọi `node cli.mjs run-due`.';
    if (mode === 'agent') {
      return { info: { jobId: job.id, templateId: job.templateId, status: 'scheduled', runAt: job.runAt, note, promptFile: p.prompt, next: 'Viết cảnh theo PROMPT và submit_scene TRƯỚC giờ hẹn; tới giờ app tự render và chép ra OUTPUT_DIR.' },
        prompt: withPrompt ? fs.readFileSync(p.prompt, 'utf8') : null };
    }
    return { info: { jobId: job.id, templateId: job.templateId, status: 'scheduled', runAt: job.runAt, note } };
  }
  if (mode === 'agent' || resolveMode('auto') === 'manual') {
    const done = await runJob(job.id);
    return { info: { jobId: job.id, templateId: job.templateId, status: done.status, promptFile: p.prompt,
      next: 'Viết TOÀN BỘ scene/index.html theo PROMPT, gọi submit_scene({jobId, html, brief}), rồi preview_job để tự nhìn và sửa (≤2 vòng), cuối cùng render_job.' },
      prompt: withPrompt ? fs.readFileSync(p.prompt, 'utf8') : null };
  }
  spawnDetached(['run', job.id]); // tiến trình riêng: tắt client vẫn chạy tiếp
  return { info: { jobId: job.id, templateId: job.templateId, status: 'queued', engine: resolveMode('auto'), note: 'Đang tự sinh cảnh + render (1–5 phút) ở tiến trình nền. Gọi get_job để xem trạng thái.' } };
}

server.registerTool('create_video', {
  title: 'Tạo video',
  description: [
    'Tạo job video từ mẫu + nội dung. Truyền templateId (1 mẫu) HOẶC templateIds (mảng, tối đa ' + MAX_BATCH + ' mẫu): mỗi mẫu 1 job, cùng nội dung/thời lượng/âm thanh/chế độ/model;',
    'kiểm cả lô trước, 1 id sai hoặc chưa có guidance thì không tạo job nào. Nhiều mẫu thì trả {jobs:[...]}, mỗi job có promptFile (đọc file đó thay vì PROMPT kèm theo).',
    'mode "auto": app tự sinh cảnh (Claude API → Claude Code) rồi render, trả jobId ngay; theo dõi bằng get_job. model "auto" thì mỗi job tự chọn theo mẫu của nó.',
    'mode "agent": trả về PROMPT; chính mày viết scene/index.html theo PROMPT rồi gọi submit_scene → preview_job → render_job.',
    'runAt (ISO, vd 2026-11-28T07:00:00+07:00): hẹn giờ; job ở trạng thái scheduled, chạy khi tới giờ (cần server app đang bật hoặc Task Scheduler gọi run-due).',
  ].join(' '),
  inputSchema: {
    templateId: z.string().regex(/^\d{1,3}$/).optional().describe('1 mẫu. Dùng templateIds cho nhiều mẫu.'),
    templateIds: z.array(z.string().regex(/^\d{1,3}$/)).min(1).max(MAX_BATCH).optional()
      .describe(`Nhiều mẫu (tối đa ${MAX_BATCH}), thay cho templateId: tạo 1 job mỗi mẫu với cùng nội dung + tuỳ chọn.`),
    content: z.string().min(5).max(4000),
    mode: z.enum(['auto', 'agent']).default('auto'),
    model: z.enum(['auto', 'opus', 'sonnet', 'haiku']).optional().describe('Model viết cảnh (chế độ auto). auto = Opus cho mẫu 3D/shader, Sonnet cho mẫu 2D.'),
    durationS: z.union([z.number().min(3).max(MAX_DURATION_S), z.string().regex(/^\s*\d{1,4}\s*s?\s*$|^\s*\d{1,2}:[0-5]\d\s*$/)]).optional()
      .describe('Thời lượng: 3 giây → 10 phút; số giây (90) hoặc "phút:giây" ("1:30"). Mặc định 8. > 60s: chia nhiều cảnh, render lâu (8s video ≈ 20–60s render) và tốn token hơn.'),
    runAt: z.string().optional(),
    audio: audioSchema.optional().describe('Âm thanh. Mặc định {music:"auto", voice:"auto", sfx:true}: AI chọn nhạc/tiếng động theo mẫu, chỉ đọc lời khi mẫu có narration.'),
  },
}, async ({ templateId, templateIds, content, mode, model, durationS, runAt, audio }) => {
  if (templateId && templateIds) return fail('Chỉ truyền 1 trong 2: templateId hoặc templateIds');
  if (!templateId && !templateIds) return fail('Thiếu templateId (1 mẫu) hoặc templateIds (nhiều mẫu)');
  const common = { content, durationS, mode: mode === 'agent' ? 'manual' : 'auto', model, runAt, source: 'mcp', audio };
  if (templateIds && templateIds.length > 1) {
    let jobs;
    try { jobs = createJobs({ ...common, templateIds }); } catch (e) { return fail(e.message); }
    const list = [];
    for (const job of jobs) list.push((await startForMcp(job, mode, false)).info);
    const next = mode === 'agent' ? 'Với từng job: đọc promptFile, viết scene/index.html, submit_scene → preview_job → render_job.' : 'Gọi get_job từng jobId để xem trạng thái.';
    return { content: [json({ count: list.length, jobs: list, next })] };
  }
  let job;
  try { job = createJob({ ...common, templateId: templateId || templateIds[0] }); } catch (e) { return fail(e.message); }
  const r = await startForMcp(job, mode, true);
  return { content: r.prompt ? [json(r.info), text(r.prompt)] : [json(r.info)] };
});

server.registerTool('rewrite_script', {
  title: 'Viết lại kịch bản',
  description: 'Viết lại nội dung thô thành kịch bản hợp mẫu (theo §1–§3 và §10 của guidance: ô nội dung, giới hạn ký tự) và thời lượng. Giữ đúng ý, số liệu, thương hiệu, CTA; không bịa số liệu thật. Trả {script, notes, engine, usage}; dùng script làm content cho create_video. Mất 20–90 giây. Engine: Claude API (REWRITE_MODEL) → Claude Code headless.',
  inputSchema: {
    templateId: z.string().regex(/^\d{1,3}$/),
    content: z.string().min(10).max(4000),
    durationS: z.union([z.number().min(3).max(MAX_DURATION_S), z.string().max(8)]).optional(),
  },
}, async ({ templateId, content, durationS }) => {
  try {
    return { content: [json(await rewriteScript({ templateId, content, durationS }))] };
  } catch (e) { return fail(e.message); }
});

server.registerTool('submit_scene', {
  title: 'Nộp cảnh HTML',
  description: 'Ghi jobs/<jobId>/scene/index.html (chỉ trong thư mục job) và scene/audio.json (nhạc + tiếng động + lời, AUTHORING §9; thiếu thì video không tiếng). Kiểm tĩnh như engine (không gọi mạng, không Math.random/Date.now, đủ VideoScene.define…). Lỗi → giữ bản cũ và trả danh sách lỗi.',
  inputSchema: { jobId: z.string().regex(/^[\w-]{1,80}$/), html: z.string().min(50).max(2_000_000), brief: z.union([z.string(), z.record(z.string(), z.any())]).optional(),
    audio: z.union([z.string(), z.record(z.string(), z.any())]).optional().describe('Nội dung scene/audio.json (AUTHORING §9)') },
}, async ({ jobId, html, brief, audio }) => {
  try {
    if (audio !== undefined) await saveAudioSpec(jobId, audio);
    const r = submitScene(jobId, html, brief);
    return r.ok ? { content: [json({ ok: true, warnings: r.warnings, meta: r.meta, next: 'Gọi preview_job để xem lưới 16 khung.' })] }
      : { isError: true, content: [json({ ok: false, errors: r.errors, warnings: r.warnings })] };
  } catch (e) { return fail(e.message); }
});

server.registerTool('preview_job', {
  title: 'Xem preview',
  description: 'Dựng preview.jpg (lưới 4×4 = 16 khung cách đều, khoảng 10–15 giây) và trả ẢNH để mày tự nhìn; kèm ảnh lưới của video tham chiếu nếu máy có (include_reference).',
  inputSchema: { jobId: z.string().regex(/^[\w-]{1,80}$/), include_reference: z.boolean().default(true) },
}, async ({ jobId, include_reference }) => {
  try {
    // Máy bận thì preview phải xếp hàng: chờ tối đa 100 giây (dưới mức timeout hay gặp của client),
    // chưa xong thì báo gọi lại; lần gọi sau dùng tiếp đúng lượt preview đang chạy.
    let pending = previews.get(jobId);
    if (!pending) {
      pending = previewJob(jobId).finally(() => setTimeout(() => previews.delete(jobId), 60_000));
      previews.set(jobId, pending);
    }
    const r = await Promise.race([pending, new Promise((res) => setTimeout(() => res(null), 100_000))]);
    if (!r) return { content: [json({ ok: false, pending: true, note: 'Preview đang xếp hàng (máy đang render nhiều video). Gọi lại preview_job sau 30–60 giây.' })] };
    previews.delete(jobId);
    if (!r.ok) return { isError: true, content: [json({ ok: false, errors: r.errors })] };
    const p = jobPaths(jobId);
    const content = [text('preview.jpg — cảnh của job (đọc trái→phải, trên→dưới):'),
      { type: 'image', data: fs.readFileSync(p.preview).toString('base64'), mimeType: 'image/jpeg' }];
    const ref = path.join(jobDir(jobId), 'ref-sheet.jpg');
    if (include_reference && fs.existsSync(ref)) {
      content.push(text('ref-sheet.jpg — video tham chiếu cùng dạng lưới:'), { type: 'image', data: fs.readFileSync(ref).toString('base64'), mimeType: 'image/jpeg' });
    }
    content.push(text('Đối chiếu §12 Tự kiểm trong guidance. Sửa thì submit_scene lại; ổn thì render_job.'));
    return { content };
  } catch (e) { return fail(e.message); }
});

server.registerTool('render_job', {
  title: 'Render MP4',
  description: 'Preview + render MP4 1080×1920 30fps (video 8 giây mất khoảng 20–60 giây; video dài tăng theo tỉ lệ), rồi chép ra OUTPUT_DIR nếu có. Chờ tối đa ~110 giây; lâu hơn thì trả trạng thái và mày gọi get_job.',
  inputSchema: { jobId: z.string().regex(/^[\w-]{1,80}$/) },
}, async ({ jobId }) => {
  try {
    const before = readJob(jobId);
    if (!before) return fail('Không thấy job ' + jobId);
    if (['previewing', 'rendering', 'generating'].includes(before.status) && jobActive(jobId)) {
      return { content: [json({ ...jobSummary(before), note: 'Job đang chạy, gọi get_job sau.' })] };
    }
    spawnDetached(['render', jobId]); // tiến trình riêng: tắt client vẫn render tiếp
    const done = await waitJob(jobId, 110_000, before.updatedAt || '');
    const j = jobSummary(done);
    if (done?.status === 'error') return { isError: true, content: [json(j)] };
    if (done?.status !== 'done') j.note = 'Render vẫn đang chạy ở tiến trình nền (máy bận). Gọi get_job sau 1 phút.';
    return { content: [json(j)] };
  } catch (e) { return fail(e.message); }
});

server.registerTool('set_audio', {
  title: 'Đổi tiếng video đã dựng',
  description: [
    'Trộn tiếng mới (nhạc / giọng đọc / tiếng động) và ghép vào hình ĐÃ DỰNG, không dựng lại hình. out.mp4 thành bản mới nhất, bản cũ giữ ở versions/out-<n>.mp4.',
    'Trường bỏ trống = giữ như hiện tại. Chọn giọng mà video chưa có lời đọc → AI viết 1–3 câu ngắn. Gọi không tham số (chỉ jobId) để xem lựa chọn + các bản đang có.',
    'Chọn giọng Anh (af_heart…) thì AI viết lời tiếng Anh. VieNeu (giọng trên máy) đọc mất 1–10 phút tuỳ máy, Kokoro (giọng Anh) vài giây/câu; chờ tối đa ~100 giây, lâu hơn thì gọi get_job.',
  ].join(' '),
  inputSchema: { jobId: z.string().regex(/^[\w-]{1,80}$/), music: audioSchema.shape.music, voice: audioSchema.shape.voice, sfx: audioSchema.shape.sfx },
}, async ({ jobId, music, voice, sfx }) => {
  try {
    if (!readJob(jobId)) return fail('Không thấy job ' + jobId);
    if (music === undefined && voice === undefined && sfx === undefined) {
      const o = audioOptions();
      return { content: [json({ current: readJob(jobId).audio || null, versions: listVersions(jobId), music: o.music.map((m) => m.id), voices: o.voices.map((v) => v.id), hint: o.hint })] };
    }
    const run = reAudio(jobId, { music, voice, sfx });
    const r = await Promise.race([run, new Promise((res) => setTimeout(() => res(null), 100_000))]);
    if (!r) { run.catch(() => {}); return { content: [json({ pending: true, note: 'Đang trộn tiếng (VieNeu đọc lâu). Gọi get_job sau 1–2 phút; xong khi audioStatus = "done".' })] }; }
    return { content: [json({ ok: true, file: r.file, version: r.version, lufs: +r.lufs.toFixed(1), warnings: r.warnings, voice: r.voice, versions: listVersions(jobId) })] };
  } catch (e) { return fail(e.message); }
});

server.registerTool('get_job', {
  title: 'Trạng thái job',
  description: 'Trạng thái, lỗi, đường dẫn MP4/preview, chi phí API và 30 dòng log cuối của 1 job.',
  inputSchema: { jobId: z.string().regex(/^[\w-]{1,80}$/) },
}, async ({ jobId }) => {
  try {
    const j = readJob(jobId);
    if (!j) return fail('Không thấy job ' + jobId);
    return { content: [json({ ...jobSummary(j), log: readLog(jobId, 30) })] };
  } catch (e) { return fail(e.message); }
});

server.registerTool('list_jobs', {
  title: 'Danh sách job',
  description: 'Các job gần nhất (mới trước).',
  inputSchema: { limit: z.number().int().min(1).max(100).default(20) },
}, async ({ limit }) => ({ content: [json(listJobs().slice(0, limit).map(jobSummary))] }));

// ---- Edit video của bạn (edit/) -----------------------------------------------------------------------------------
const editSummary = (id) => {
  const v = editView(id, { withLog: true });
  if (!v) return null;
  return {
    editId: v.id, status: v.status, action: v.action, step: v.step, pct: v.pct, stepIndex: v.stepIndex, steps: v.steps, error: v.error || null, reviseError: v.reviseError || null,
    style: v.style, source: v.source, music: v.music, names: v.names, draft: v.draft,
    files: v.files, fixes: v.fixes, revisions: v.revisions, checks: v.checks, timings: v.timings, log: (v.log || []).slice(-15),
  };
};
server.registerTool('edit_video', {
  title: 'Dựng lại video tự quay (Edit video)',
  description: [
    'Dựng lại 1 video người dùng TỰ QUAY (nói trước máy, tiếng Việt) theo 1 kiểu edit: cắt ngập ngừng/nói lại (LLM), phụ đề tiếng Việt, zoom, reframe 9:16, nhạc tự hạ khi nói, sfx, −14 LUFS → MP4 1080×1920.',
    'Chạy ở tiến trình nền (vài phút: video 35 giây ≈ 3–4 phút trên RTX 3070 Ti). Trả editId ngay; gọi get_edit để xem tiến độ và đường dẫn MP4.',
    'Cần cài 1 lần: node edit/setup.mjs. style: ' + (() => { try { return editStyles().map((x) => `${x.id} (${x.name})`).join(', '); } catch { return 'sach-gon, phu-de-nay-mau'; } })() + '.',
  ].join(' '),
  inputSchema: {
    path: z.string().min(1).describe('đường dẫn file video trên máy (mp4/mov/…)'),
    style: z.string().default('sach-gon'),
    music: z.string().optional().describe('đường dẫn file nhạc, hoặc tên nhạc tổng hợp: ' + MUSIC_STYLES.join(' | ') + ', hoặc none'),
    notes: z.string().max(2000).optional().describe('lời dặn thêm cho người dựng (vd "bỏ câu chào đầu")'),
    names: z.array(z.string()).max(40).optional().describe('tên riêng/thuật ngữ viết đúng, để LLM sửa chữ máy nghe sai (vd ["Lumfin"])'),
    draft: z.boolean().optional().describe('true: phụ đề nháp PIL (nhanh hơn ~1 phút)'),
  },
}, async ({ path: video, style, music, notes, names, draft }) => {
  try {
    const ready = editReady();
    if (!ready.ready) return fail(ready.note);
    let musicFile = null;
    if (music && music !== 'none') {
      if (MUSIC_STYLES.includes(music)) {
        const { writeMusic } = await import('../engine/audio/music.mjs');
        const f = path.join(ROOT, 'engine', 'audio', 'samples', `music-${music}-60s.wav`);
        if (!fs.existsSync(f)) { fs.mkdirSync(path.dirname(f), { recursive: true }); writeMusic(music, f, 60, 1); }
        musicFile = f;
      } else musicFile = music;
    }
    const job = await createEdit({ video, style, music: musicFile, content: notes, names, draft });
    const p = spawn(process.execPath, [path.join(ROOT, 'cli.mjs'), 'edit-run', job.id], { cwd: ROOT, detached: true, stdio: 'ignore', windowsHide: true, env: process.env });
    p.unref();
    return { content: [json({ ...editSummary(job.id), note: 'Đang dựng ở tiến trình nền. Gọi get_edit sau 1–2 phút.' })] };
  } catch (e) { return fail(e.message); }
});

server.registerTool('revise_edit', {
  title: 'Sửa bản edit bằng lời',
  description: 'Sửa 1 bản Edit video đã dựng xong bằng lời ("bỏ 3 giây đầu", "bỏ đoạn 12s", "zoom ít lại", "nhạc nhỏ lại"): LLM sửa EDL rồi render lại, KHÔNG phân tích lại. Bản cũ giữ ở versions/out-<n>.mp4. Chạy nền; gọi get_edit để xem.',
  inputSchema: { editId: z.string().regex(EDIT_ID_RE), instruction: z.string().min(1).max(1000) },
}, async ({ editId, instruction }) => {
  try {
    const job = readEditJob(editId);
    if (!job) return fail('Không thấy edit ' + editId);
    if (['queued', 'running'].includes(job.status)) return fail('Edit này đang chạy, chờ xong rồi sửa (get_edit).');
    if (!fs.existsSync(path.join(ROOT, 'edits', editId, 'state.json'))) return fail('Edit này chưa dựng xong lần đầu.');
    // lời sửa qua file, không qua argv (lời bắt đầu bằng '--' sẽ bị hiểu thành cờ)
    const reqFile = path.join(ROOT, 'edits', editId, 'revise-request.txt');
    fs.writeFileSync(reqFile, instruction);
    const p = spawn(process.execPath, [path.join(ROOT, 'cli.mjs'), 'edit-revise', editId, '--file', reqFile], { cwd: ROOT, detached: true, stdio: 'ignore', windowsHide: true, env: process.env });
    p.unref();
    await new Promise((r) => setTimeout(r, 1500));
    return { content: [json({ ...editSummary(editId), note: 'Đang sửa + render lại ở tiến trình nền. Gọi get_edit sau 1–2 phút.' })] };
  } catch (e) { return fail(e.message); }
});

server.registerTool('get_edit', {
  title: 'Trạng thái Edit video',
  description: 'Trạng thái, bước đang chạy, đường dẫn MP4/EDL, chữ LLM đã sửa (để người xem lại), các lần sửa, kết quả kiểm và log cuối của 1 bản Edit video. Không truyền editId → danh sách gần nhất + kiểu edit có sẵn.',
  inputSchema: { editId: z.string().regex(EDIT_ID_RE).optional() },
}, async ({ editId }) => {
  try {
    if (!editId) {
      const { listEdits } = await import('../edit/jobs.mjs');
      return { content: [json({ ready: editReady(), styles: editStyles(), edits: listEdits(20).map((v) => ({ editId: v.id, status: v.status, style: v.style, source: v.sourceName, out: v.files.out, updatedAt: v.updatedAt })) })] };
    }
    const v = editSummary(editId);
    return v ? { content: [json(v)] } : fail('Không thấy edit ' + editId);
  } catch (e) { return fail(e.message); }
});

await server.connect(new StdioServerTransport());
console.error('[lumreels mcp] sẵn sàng (stdio)');
