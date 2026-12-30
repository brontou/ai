import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MCP_PROMPTS,
  MCP_PROTOCOL_VERSION,
  MCP_RESOURCES,
  MCP_TOOLS,
  dispatchMcpMessage,
  extractBearerToken,
  generateMcpToken,
  hashMcpToken,
  validateImportUrl,
  validatePlaybookSlug,
  validateSafeSettingUpdate,
  verifyMcpToken,
} from '../mcp-core';

test('token generation, hashing, and timing-safe verification', () => {
  const token = generateMcpToken();
  assert.ok(token.startsWith('gta_mcp_'));
  assert.ok(token.length >= 40);

  const hash = hashMcpToken(token);
  assert.equal(verifyMcpToken(token, { storedHash: hash }), true);
  assert.equal(verifyMcpToken('gta_mcp_wrong', { storedHash: hash }), false);
  assert.equal(verifyMcpToken('', { storedHash: hash }), false);

  // envToken overrides storedHash
  assert.equal(verifyMcpToken('env_secret', { envToken: 'env_secret', storedHash: hash }), true);
  assert.equal(verifyMcpToken(token, { envToken: 'env_secret', storedHash: hash }), false);
});

test('extractBearerToken parses Authorization Bearer and x-mcp-token headers', () => {
  assert.equal(extractBearerToken({ authorization: 'Bearer abc123' }), 'abc123');
  assert.equal(extractBearerToken({ authorization: 'bearer xyz' }), 'xyz');
  assert.equal(extractBearerToken({ xMcpToken: 'alt-tok' }), 'alt-tok');
  assert.equal(extractBearerToken({ authorization: 'Basic foo' }), null);
  assert.equal(extractBearerToken({}), null);
});

test('validateSafeSettingUpdate blocks secrets and validates expanded v2.0 settings', () => {
  assert.equal(validateSafeSettingUpdate('ytClientSecret', 'nope').ok, false);
  assert.equal(validateSafeSettingUpdate('tgControlBotToken', 'nope').ok, false);
  assert.equal(validateSafeSettingUpdate('hunterEnabled', 'true').ok, true);
  assert.deepEqual(validateSafeSettingUpdate('hunterEnabled', 'false'), { ok: true, key: 'hunterEnabled', value: false });
  assert.deepEqual(validateSafeSettingUpdate('clipMaxDuration', 180), { ok: true, key: 'clipMaxDuration', value: 180 });
  assert.equal(validateSafeSettingUpdate('clipMaxDuration', 999).ok, false);
  assert.equal(validateSafeSettingUpdate('quality', 'ultra').ok, false);
  assert.deepEqual(validateSafeSettingUpdate('quality', 'high'), { ok: true, key: 'quality', value: 'high' });
  assert.deepEqual(validateSafeSettingUpdate('verticalFraming', 'blur'), { ok: true, key: 'verticalFraming', value: 'blur' });
  assert.equal(validateSafeSettingUpdate('verticalFraming', 'stretch').ok, false);
  assert.deepEqual(validateSafeSettingUpdate('ytPrivacy', 'public'), { ok: true, key: 'ytPrivacy', value: 'public' });
  assert.equal(validateSafeSettingUpdate('ytPrivacy', 'friends').ok, false);
});

test('validatePlaybookSlug and validateImportUrl reject traversal and unsafe URLs', () => {
  assert.equal(validatePlaybookSlug('gta6-viral-hooks'), true);
  assert.equal(validatePlaybookSlug('../etc/passwd'), false);
  assert.equal(validatePlaybookSlug('UPPER_CASE'), false);
  assert.equal(validateImportUrl('https://www.youtube.com/watch?v=abc12345678'), true);
  assert.equal(validateImportUrl('https://kick.com/yassplaystv/videos/1234'), true);
  assert.equal(validateImportUrl('http://127.0.0.1:3000/api/settings'), false);
  assert.equal(validateImportUrl('https://evil.example/video.mp4'), false);
});

test('dispatchMcpMessage handles initialize, tools, resources, prompts, and errors', async () => {
  const handlers = {
    callTool: async (name: string, args: Record<string, unknown>) => ({ called: name, args }),
    readResource: async (uri: string) => ({ uri, ok: true }),
  };

  const init = await dispatchMcpMessage({ jsonrpc: '2.0', id: 1, method: 'initialize' }, handlers);
  assert.equal((init?.result as { protocolVersion: string }).protocolVersion, MCP_PROTOCOL_VERSION);

  const notif = await dispatchMcpMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }, handlers);
  assert.equal(notif, null);

  const list = await dispatchMcpMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, handlers);
  assert.equal((list?.result as { tools: unknown[] }).tools.length, MCP_TOOLS.length);
  assert.ok(MCP_TOOLS.length >= 25);

  const call = await dispatchMcpMessage(
    { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'get_schedule', arguments: {} } },
    handlers
  );
  assert.equal((call?.result as { isError: boolean }).isError, false);
  assert.deepEqual((call?.result as { structuredContent: unknown }).structuredContent, {
    called: 'get_schedule',
    args: {},
  });

  const unknownTool = await dispatchMcpMessage(
    { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'run_shell', arguments: {} } },
    handlers
  );
  assert.equal(unknownTool?.error?.code, -32602);

  const resList = await dispatchMcpMessage({ jsonrpc: '2.0', id: 5, method: 'resources/list' }, handlers);
  assert.equal((resList?.result as { resources: unknown[] }).resources.length, MCP_RESOURCES.length);

  const resRead = await dispatchMcpMessage(
    { jsonrpc: '2.0', id: 6, method: 'resources/read', params: { uri: 'studio://schedule' } },
    handlers
  );
  assert.ok((resRead?.result as { contents: unknown[] }).contents.length === 1);

  const promptList = await dispatchMcpMessage({ jsonrpc: '2.0', id: 7, method: 'prompts/list' }, handlers);
  assert.equal((promptList?.result as { prompts: unknown[] }).prompts.length, MCP_PROMPTS.length);

  const promptGet = await dispatchMcpMessage(
    { jsonrpc: '2.0', id: 8, method: 'prompts/get', params: { name: 'studio_daily_manager', arguments: { targetSlots: 6 } } },
    handlers
  );
  assert.ok((promptGet?.result as { messages: unknown[] }).messages.length === 1);

  const missingMethod = await dispatchMcpMessage({ jsonrpc: '2.0', id: 9, method: 'nope/method' }, handlers);
  assert.equal(missingMethod?.error?.code, -32601);
});
