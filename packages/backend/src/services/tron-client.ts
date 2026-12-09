// Klient mot tron-data, JABS MCP-API mot databaserna (ersätter QueryService på 192.168.62.15).
// Pratar MCP (JSON-RPC över Streamable HTTP) och anropar verktyget db_query.
//
// Miljövariabler (packages/backend/.env):
//   TRON_MCP_URL    – standard https://tron.jabs.se:8765/mcp/data
//   TRON_MCP_TOKEN  – bearer-token för tron-data (krävs)

const TRON_URL = process.env.TRON_MCP_URL || 'https://tron.jabs.se:8765/mcp/data';
const PROTOCOL_VERSION = '2025-03-26';

export interface QueryResult {
  columns: string[];
  rows: Record<string, unknown>[];
  row_count?: number;
  truncated?: boolean;
}

interface JsonRpcResponse {
  jsonrpc: '2.0';
  id?: number | string;
  result?: any;
  error?: { code: number; message: string };
}

let sessionId: string | null = null;
let initializing: Promise<void> | null = null;
let nextId = 1;

function token(): string {
  const t = process.env.TRON_MCP_TOKEN;
  if (!t) throw new Error('TRON_MCP_TOKEN saknas i miljön');
  return t;
}

function headers(): Record<string, string> {
  const h: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    Authorization: `Bearer ${token()}`,
    'MCP-Protocol-Version': PROTOCOL_VERSION,
  };
  if (sessionId) h['Mcp-Session-Id'] = sessionId;
  return h;
}

// Svaret kan vara ren JSON eller en SSE-ström; plocka ut meddelandet med rätt id.
async function readResponse(res: Response, id: number): Promise<JsonRpcResponse> {
  const type = res.headers.get('content-type') || '';
  const text = await res.text();
  if (type.includes('text/event-stream')) {
    for (const block of text.split(/\r?\n\r?\n/)) {
      const data = block
        .split(/\r?\n/)
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trimStart())
        .join('\n');
      if (!data) continue;
      const msg = JSON.parse(data) as JsonRpcResponse;
      if (msg.id === id) return msg;
    }
    throw new Error('tron-data: inget svar i händelseströmmen');
  }
  return JSON.parse(text) as JsonRpcResponse;
}

async function rpc(method: string, params: unknown): Promise<any> {
  const id = nextId++;
  const res = await fetch(TRON_URL, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
  });
  if (!res.ok) {
    const err = new Error(`tron-data HTTP ${res.status}`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  const sid = res.headers.get('mcp-session-id');
  if (sid) sessionId = sid;
  const msg = await readResponse(res, id);
  if (msg.error) throw new Error(`tron-data: ${msg.error.message}`);
  return msg.result;
}

async function initialize(): Promise<void> {
  sessionId = null;
  await rpc('initialize', {
    protocolVersion: PROTOCOL_VERSION,
    capabilities: {},
    clientInfo: { name: 'byggnytt-backend', version: '1.0.0' },
  });
  await fetch(TRON_URL, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
  });
}

async function ensureSession(): Promise<void> {
  if (sessionId) return;
  if (!initializing) initializing = initialize().finally(() => (initializing = null));
  await initializing;
}

async function callTool(name: string, args: Record<string, unknown>): Promise<unknown> {
  await ensureSession();
  let result;
  try {
    result = await rpc('tools/call', { name, arguments: args });
  } catch (err) {
    // Sessionen kan ha gått ut (servern omstartad): initiera om och försök en gång till.
    const status = (err as { status?: number }).status;
    if (status !== 400 && status !== 404) throw err;
    sessionId = null;
    await ensureSession();
    result = await rpc('tools/call', { name, arguments: args });
  }
  const text = (result?.content ?? [])
    .filter((c: { type: string }) => c.type === 'text')
    .map((c: { text: string }) => c.text)
    .join('');
  if (result?.isError) throw new Error(`tron-data ${name}: ${text}`);
  if (result?.structuredContent) return result.structuredContent;
  return JSON.parse(text);
}

// Read-only SELECT mot en källa (webshop, db2, yggdrasil …). Max 1 000 rader.
export async function dbQuery(source: string, sql: string): Promise<QueryResult> {
  const r = (await callTool('db_query', { source, sql })) as QueryResult & { error?: string };
  if (r.error) throw new Error(`tron-data db_query: ${r.error}`);
  if (!Array.isArray(r.rows)) throw new Error('tron-data db_query: oväntat svar');
  return r;
}
