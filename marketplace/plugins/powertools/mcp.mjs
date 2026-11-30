// MCP stdio transport uses one JSON-RPC message per line. Stdout is protocol-only.
import { createInterface } from 'node:readline';
import { readFile } from 'node:fs/promises';
import { scan } from './history.mjs';

const name = 'codex_usage';
const versions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const resource = { uri: 'ui://powertools/usage.html', name: 'Codex Powertools', mimeType: 'text/html;profile=mcp-app' };
const tool = { name, title: 'Codex Powertools',
  _meta: { ui: { resourceUri: resource.uri, visibility: ['model', 'app'] }, 'openai/ui': { entrypoints: [{ type: 'global' }, { type: 'thread' }] } }, description: '汇总本机 Codex 用量、每日 Tokens、输入缓存及最近额度采样。默认全部历史。只返回聚合数据。',
  inputSchema: { type: 'object', properties: { days: { type: 'integer', minimum: 1, maximum: 3650, description: '最近几个本地自然日' } }, additionalProperties: false },
  annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false } };
const searchTool = {
  name: 'codex_search_sessions', title: '搜索本机会话',
  description: '按用户提供的关键词搜索本机 Codex 会话。只返回最近匹配会话的标题、ID 和活动时间。',
  inputSchema: { type: 'object', properties: { query: { type: 'string', minLength: 1, maxLength: 256 } },
    required: ['query'], additionalProperties: false },
  annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }
};
async function reply(req) {
  if (!req || req.jsonrpc !== '2.0' || typeof req.method !== 'string')
    return { error: { code: -32600, message: 'Invalid request' } };
  if (req.id === undefined) return null;
  switch (req.method) {
    case 'initialize':
      return { result: { protocolVersion: versions.includes(req.params?.protocolVersion) ? req.params.protocolVersion : versions[0],
        capabilities: { tools: {}, resources: {} }, serverInfo: { name: 'codex-powertools', version: '0.1.0' } } };
    case 'ping': return { result: {} };
    case 'resources/list': return { result: { resources: [resource] } };
    case 'resources/templates/list': return { result: { resourceTemplates: [] } };
    case 'resources/read':
      if (req.params?.uri !== resource.uri) return { error: { code: -32002, message: 'Resource not found' } };
      return { result: { contents: [{ uri: resource.uri, mimeType: resource.mimeType,
        text: await readFile(new URL('./panel.html', import.meta.url), 'utf8') }] } };
    case 'tools/list': return { result: { tools: [tool, searchTool] } };
    case 'tools/call': {
      const args = req.params?.arguments ?? {};
      if (req.params?.name === searchTool.name) {
        if (typeof args.query !== 'string' || !args.query.trim() || args.query.length > 256 ||
            Object.keys(args).some(k => k !== 'query'))
          return { error: { code: -32602, message: 'Expected a search query of 1–256 characters' } };
        const { sessions, issues } = await scan({ query: args.query.trim() });
        const data = { matches: sessions.length, issues,
          sessions: sessions.slice(0, 20).map(({ id, title, updatedAt }) => ({ id, title, updatedAt })) };
        return { result: { content: [{ type: 'text', text: JSON.stringify(data) }] } };
      }
      if (req.params?.name !== name || typeof args !== 'object' || Array.isArray(args) || Object.keys(args).some(k => k !== 'days') ||
        (args.days !== undefined && (!Number.isInteger(args.days) || args.days < 1 || args.days > 3650)))
        return { error: { code: -32602, message: 'Invalid tool or arguments' } };
      const { sessions, ...summary } = await scan({ days: args.days });
      const data = { ...summary, sessionCount: sessions.length };
      return { result: { structuredContent: data, content: [{ type: 'text', text: JSON.stringify(data) }] } };
    }
    default: return { error: { code: -32601, message: 'Method not found' } };
  }
}
for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  let req, response;
  try { req = JSON.parse(line); response = await reply(req); }
  catch (err) { response = { error: { code: req === undefined ? -32700 : -32603, message: req === undefined ? 'Parse error' : 'Failed to read session statistics' } }; }
  if (response) process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: req?.id ?? null, ...response }) + '\n');
}
