import type { ToolCall } from '../../../components/chat/ToolCallGroup.tsx';
import type { Kpi } from '../../../components/data/KpiGrid.tsx';
import type { Column } from '../../../components/data/DataTable.tsx';
import type {
  ArtifactView,
  ConversationSection,
  RichTextPart,
  SchemaGroup,
  SlashCommandItem,
  SourceItem,
  StarterCardData,
  TraceSpanData,
  Turn,
} from '../types.ts';

export const SQL_Q = `SELECT a.segment,
       o.fiscal_quarter,
       SUM(o.revenue_usd)           AS revenue_usd,
       COUNT(DISTINCT o.order_id)   AS orders,
       COUNT(DISTINCT o.account_id) AS accounts
FROM   finance.fct_orders o
JOIN   finance.dim_accounts a USING (account_id)
WHERE  o.region = 'EMEA'
  AND  o.fiscal_quarter IN ('FY26-Q2', 'FY26-Q3')
GROUP  BY 1, 2
ORDER  BY 1, 2;`;

export const SQL_SLIP = `SELECT a.account_name, a.country, p.arr_usd,
       p.prev_close_date, p.close_date, p.order_form_status
FROM   finance.fct_pipeline p
JOIN   finance.dim_accounts a USING (account_id)
WHERE  p.region = 'EMEA' AND a.segment = 'Mid-Market'
  AND  p.type = 'Renewal'
  AND  p.prev_close_date BETWEEN '2026-09-01' AND '2026-09-30'
  AND  p.close_date >= '2026-10-01';`;

export const pParts = (...xs: (string | { b: string })[]): RichTextPart[] =>
  xs.map((x) => (typeof x === 'string' ? { text: x } : { text: x.b, bold: true }));

export const SEED_TOOLS: ToolCall[] = [
  {
    id: 's1',
    name: 'list_tables',
    target: 'analytics_prod.finance',
    summary: '14 tables',
    duration: '0.4s',
    status: 'done',
    input: '{\n  "warehouse": "analytics_prod",\n  "schema": "finance"\n}',
    output: 'fct_orders, fct_pipeline, fct_invoices, dim_accounts,\ndim_region, dim_fx_rates … 8 more',
  },
  {
    id: 's2',
    name: 'run_sql',
    target: 'fct_orders ⋈ dim_accounts',
    summary: '6 rows · 48.2 MB',
    duration: '2.1s',
    status: 'done',
    input: SQL_Q,
    output: '6 rows → result_7f3c (open in Data)',
  },
  {
    id: 's3',
    name: 'read_file',
    target: 'pipeline_export_sep.xlsx',
    summary: '3 sheets · 1,842 rows',
    duration: '0.9s',
    status: 'done',
    input:
      '{\n  "file": "pipeline_export_sep.xlsx",\n  "sheets": ["Renewals", "New business", "Notes"]\n}',
    output: 'Renewals: 1,204 rows · New business: 611 rows · Notes: 27 rows',
  },
  {
    id: 's4',
    name: 'create_artifact',
    target: 'Dashboard draft',
    summary: 'v2',
    duration: '1.3s',
    status: 'done',
    input:
      '{\n  "type": "dashboard",\n  "title": "EMEA Q3 revenue review",\n  "charts": 2,\n  "tables": 1\n}',
    output: 'artifact_e3q · version 2',
  },
];

export const createSeedTurns = (): Turn[] => [
  {
    id: 'u1',
    role: 'user',
    time: '10:41',
    text: 'Why did EMEA revenue drop in Q3? Break it down by segment vs Q2, and check whether the September pipeline export explains it.',
    context: [
      { kind: 'table', label: 'fct_orders' },
      { kind: 'file', label: 'pipeline_export_sep.xlsx' },
    ],
  },
  {
    id: 'a1',
    role: 'agent',
    time: '10:42',
    done: true,
    meta: '11.8s · 18.4k tokens',
    thinking: {
      live: false,
      duration: '6s',
      text: 'Revenue lives in finance.fct_orders; segment comes from dim_accounts. FY26 Q3 is Jul–Sep on the fiscal calendar. Compare Q2 and Q3 by segment first, then reconcile against the September pipeline export to separate slipped bookings from real churn. Check FX, since EMEA reports in EUR and GBP.',
    },
    tools: SEED_TOOLS,
    blocks: [
      {
        type: 'p',
        parts: pParts(
          'EMEA revenue fell ',
          { b: '8.4% quarter over quarter' },
          ', from $45.0M in Q2 to ',
          { b: '$41.2M' },
          ' in Q3. Almost all of the decline sits in Mid-Market. Enterprise was flat and SMB grew.',
        ),
      },
      {
        type: 'table',
        totalRow: true,
        columns: [
          { key: 'segment', label: 'Segment', align: 'left' },
          { key: 'q2', label: 'Q2', align: 'right' },
          { key: 'q3', label: 'Q3', align: 'right' },
          { key: 'delta', label: 'Δ QoQ', align: 'right', tone: 'delta' },
        ],
        rows: [
          { segment: 'Enterprise', q2: '$22.1M', q3: '$22.0M', delta: '−0.5%' },
          { segment: 'Mid-Market', q2: '$15.3M', q3: '$11.4M', delta: '−25.5%' },
          { segment: 'SMB', q2: '$7.6M', q3: '$7.8M', delta: '+2.6%' },
          { segment: 'Total', q2: '$45.0M', q3: '$41.2M', delta: '−8.4%' },
        ],
      },
      { type: 'h', text: 'What explains the Mid-Market drop' },
      {
        type: 'ul',
        items: [
          pParts(
            { b: 'Deal slippage, $2.6M.' },
            ' Nine DACH renewals moved from September to October in the pipeline export. They are booked, not lost.',
          ),
          pParts(
            { b: 'Churn, $0.9M.' },
            ' Four UK accounts did not renew after the July price change.',
          ),
          pParts(
            { b: 'FX, $0.4M.' },
            ' EUR weakened 2.1% against USD over the quarter.',
          ),
        ],
      },
      {
        type: 'p',
        parts: pParts(
          'Adjusted for slippage, EMEA is down ',
          { b: '2.7%' },
          ', in line with last year’s seasonal Q3 dip.',
        ),
      },
      {
        type: 'artifact',
        target: 'dash',
        title: 'EMEA Q3 revenue review',
        kind: 'Dashboard draft',
        meta: '2 charts · 1 table · v2',
      },
    ],
    followups: [
      'Drill into the nine slipped DACH renewals',
      'Turn this into a written report for the CFO',
      'Compare with Q3 last year',
    ],
  },
];

export const PROJECTS = [
  { name: 'Finance FY26', count: 12 },
  { name: 'Growth analytics', count: 8 },
  { name: 'Ops weekly', count: 5 },
];

export const CONVERSATION_SECTIONS: ConversationSection[] = [
  {
    section: 'Pinned',
    items: [
      { id: 'c1', title: 'EMEA Q3 revenue review', meta: 'Finance FY26' },
      { id: 'c2', title: 'Board deck metrics, FY26', meta: 'Finance FY26' },
    ],
  },
  {
    section: 'Today',
    items: [
      { id: 'c3', title: 'Churn cohort definitions', meta: 'Growth analytics' },
      { id: 'c4', title: 'Pipeline coverage by rep', meta: 'Ops weekly' },
    ],
  },
  {
    section: 'Previous 7 days',
    items: [
      { id: 'c5', title: 'NRR bridge, Q2 to Q3', meta: 'Finance FY26' },
      { id: 'c6', title: 'Marketing spend vs. CAC', meta: 'Growth analytics' },
      { id: 'c7', title: 'Warehouse cost by team', meta: 'Ops weekly' },
      { id: 'c8', title: 'Support SLA trends', meta: 'Ops weekly' },
    ],
  },
];

export const SLASH_COMMANDS: SlashCommandItem[] = [
  { name: '/chart', desc: 'Chart the last result', icon: 'chart-column' },
  { name: '/sql', desc: 'Write and run a query', icon: 'terminal' },
  { name: '/dashboard', desc: 'Add to the dashboard draft', icon: 'layout-dashboard' },
  { name: '/report', desc: 'Draft a written report', icon: 'file-text' },
  { name: '/explain', desc: 'Explain a metric definition', icon: 'book-open' },
];

export const SOURCES: SourceItem[] = [
  { kind: 'table', label: 'fct_orders', desc: 'finance · 48.2M rows' },
  { kind: 'table', label: 'dim_accounts', desc: 'finance · 18.4K rows' },
  { kind: 'table', label: 'fct_pipeline', desc: 'finance · 212K rows' },
  { kind: 'table', label: 'dim_fx_rates', desc: 'finance · 1.1K rows' },
  { kind: 'file', label: 'pipeline_export_sep.xlsx', desc: 'Upload · 1.2 MB' },
  { kind: 'file', label: 'targets_fy26.csv', desc: 'Upload · 84 KB' },
  { kind: 'doc', label: 'metric_definitions.md', desc: 'Knowledge' },
];

export const SCHEMAS: SchemaGroup[] = [
  {
    id: 'finance',
    tables: [
      { name: 'fct_orders', rows: '48.2M' },
      { name: 'fct_pipeline', rows: '212K' },
      { name: 'fct_invoices', rows: '1.9M' },
      { name: 'dim_accounts', rows: '18.4K' },
      { name: 'dim_region', rows: '42' },
      { name: 'dim_fx_rates', rows: '1.1K' },
    ],
  },
  {
    id: 'growth',
    tables: [
      { name: 'fct_signups', rows: '3.4M' },
      { name: 'fct_campaigns', rows: '8.2K' },
    ],
  },
  {
    id: 'ops',
    tables: [{ name: 'fct_tickets', rows: '640K' }],
  },
];

export const UPLOADED_FILES = [
  { name: 'pipeline_export_sep.xlsx', meta: '1.2 MB' },
  { name: 'targets_fy26.csv', meta: '84 KB' },
];

export const KNOWLEDGE_FILES = [
  { name: 'metric_definitions.md', meta: '4 KB' },
  { name: 'fiscal_calendar.md', meta: '2 KB' },
  { name: 'fx_policy.pdf', meta: '210 KB' },
];

export const STARTERS: StarterCardData[] = [
  {
    icon: 'trending-down',
    title: 'Explain a metric change',
    prompt: 'Why did EMEA revenue drop in Q3?',
  },
  {
    icon: 'layout-dashboard',
    title: 'Build a dashboard draft',
    prompt: 'Weekly bookings by region against Q4 targets',
  },
  {
    icon: 'file-spreadsheet',
    title: 'Profile an uploaded file',
    prompt: 'Summarize pipeline_export_sep.xlsx',
  },
  {
    icon: 'file-text',
    title: 'Write a report',
    prompt: 'Draft a CFO report on Q3 performance',
  },
];

export const ARTIFACT_HEADERS: Record<
  ArtifactView,
  { kind: string; title: string; meta?: string }
> = {
  dash: { kind: 'Dashboard draft', title: 'EMEA Q3 revenue review' },
  report: {
    kind: 'Report draft',
    title: 'EMEA Q3 revenue: what changed and why',
    meta: 'v1 · Updated 10:44 · 3 min read',
  },
  table: {
    kind: 'Query result',
    title: 'result_7f3c',
    meta: '6 rows · 2.1s · 48.2 MB scanned · analytics_prod',
  },
};

export const KPI_ITEMS: Kpi[] = [
  { label: 'EMEA revenue', value: '$41.2M', delta: '−8.4% vs Q2', trend: 'down' },
  { label: 'Mid-Market', value: '$11.4M', delta: '−25.5% vs Q2', trend: 'down' },
  {
    label: 'Slipped renewals',
    value: '$2.6M',
    delta: '9 deals · 6 signed',
    trend: 'neutral',
  },
  { label: 'Churned ARR', value: '$0.9M', delta: '4 accounts · UK', trend: 'neutral' },
];

export const REVENUE_BY_SEGMENT = {
  categories: ['Enterprise', 'Mid-Market', 'SMB'],
  series: [
    { name: 'Q2', values: [22.1, 15.3, 7.6], color: 'var(--chart-secondary)' },
    { name: 'Q3', values: [22.0, 11.4, 7.8], color: 'var(--chart-primary)' },
  ],
  ticks: [0, 6, 12, 18, 24],
  max: 24,
};

const WEEKLY_VALUES = [3.4, 3.1, 3.6, 3.2, 2.9, 3.3, 3.0, 2.8, 3.1, 2.7, 2.4, 2.2, 2.5];
export const WEEKLY_BOOKINGS = {
  categories: WEEKLY_VALUES.map((_, i) => `W${i + 1}`),
  series: [
    {
      name: 'Bookings',
      values: WEEKLY_VALUES,
      barColors: WEEKLY_VALUES.map((_, i) =>
        i >= 10 ? 'var(--chart-primary)' : 'var(--chart-secondary)',
      ),
    },
  ],
  ticks: [] as number[],
  max: 4,
};

export const SLIPPED_RENEWALS = [
  { account: 'Kessler Logistik GmbH', cc: 'DE', arr: '$612K', status: 'Signed · Oct 2' },
  { account: 'Alpenwerk Holding', cc: 'AT', arr: '$488K', status: 'Signed · Oct 1' },
  { account: 'Rheinfeld Medien', cc: 'DE', arr: '$402K', status: 'Signed · Oct 6' },
  { account: 'Basler Präzision AG', cc: 'CH', arr: '$356K', status: 'Signed · Oct 8' },
  { account: 'Hofmann & Kurz', cc: 'DE', arr: '$214K', status: 'Pending' },
];

export const LARGEST_MOVERS = [
  {
    account: 'Aurel Systems AG',
    cc: 'CH',
    segment: 'Enterprise',
    delta: '+$390K',
    reason: 'Expansion',
  },
  {
    account: 'Kessler Logistik GmbH',
    cc: 'DE',
    segment: 'Mid-Market',
    delta: '−$612K',
    reason: 'Slipped',
  },
  {
    account: 'Alpenwerk Holding',
    cc: 'AT',
    segment: 'Mid-Market',
    delta: '−$488K',
    reason: 'Slipped',
  },
  {
    account: 'Brightwell Insurance',
    cc: 'UK',
    segment: 'Mid-Market',
    delta: '−$340K',
    reason: 'Churned',
  },
  {
    account: 'Volta Médica S.L.',
    cc: 'ES',
    segment: 'Mid-Market',
    delta: '−$177K',
    reason: 'Downsell',
  },
];

export const QUERY_RESULT_COLUMNS: Column[] = [
  { key: 'segment', label: 'segment', align: 'left' },
  { key: 'fiscal_quarter', label: 'fiscal_quarter', align: 'left' },
  { key: 'revenue_usd', label: 'revenue_usd', align: 'right' },
  { key: 'orders', label: 'orders', align: 'right' },
  { key: 'accounts', label: 'accounts', align: 'right' },
];

export const QUERY_RESULT_ROWS: Record<string, string>[] = [
  {
    segment: 'Enterprise',
    fiscal_quarter: 'FY26-Q2',
    revenue_usd: '22,104,880',
    orders: '1,204',
    accounts: '212',
  },
  {
    segment: 'Enterprise',
    fiscal_quarter: 'FY26-Q3',
    revenue_usd: '21,987,310',
    orders: '1,188',
    accounts: '209',
  },
  {
    segment: 'Mid-Market',
    fiscal_quarter: 'FY26-Q2',
    revenue_usd: '15,291,460',
    orders: '3,912',
    accounts: '846',
  },
  {
    segment: 'Mid-Market',
    fiscal_quarter: 'FY26-Q3',
    revenue_usd: '11,402,950',
    orders: '3,021',
    accounts: '803',
  },
  {
    segment: 'SMB',
    fiscal_quarter: 'FY26-Q2',
    revenue_usd: '7,604,220',
    orders: '9,844',
    accounts: '4,310',
  },
  {
    segment: 'SMB',
    fiscal_quarter: 'FY26-Q3',
    revenue_usd: '7,809,860',
    orders: '10,112',
    accounts: '4,402',
  },
];

export const TRACE_STATS = [
  { label: 'Duration', value: '11.8s' },
  { label: 'Steps', value: '6' },
  { label: 'Tokens', value: '18.4k' },
  { label: 'Cost', value: '$0.042' },
];

const toolById = Object.fromEntries(SEED_TOOLS.map((t) => [t.id, t]));

export const TRACE_SPANS: TraceSpanData[] = [
  {
    id: 'th',
    name: 'reasoning',
    kind: 'model',
    target: 'Plan the analysis',
    start: 0,
    duration: 6.0,
    input:
      'model: analyst-large · temperature 0.2\ncontext: 2 attachments, 1 table mention',
    output: '2,140 output tokens · plan with 4 steps',
  },
  {
    id: 's1',
    name: toolById.s1?.name ?? 'list_tables',
    kind: 'tool',
    target: toolById.s1?.target ?? '',
    start: 6.1,
    duration: 0.4,
    input: toolById.s1?.input ?? '',
    output: toolById.s1?.output ?? '',
  },
  {
    id: 's2',
    name: toolById.s2?.name ?? 'run_sql',
    kind: 'tool',
    target: toolById.s2?.target ?? '',
    start: 6.6,
    duration: 2.1,
    input: toolById.s2?.input ?? '',
    output: toolById.s2?.output ?? '',
  },
  {
    id: 's3',
    name: toolById.s3?.name ?? 'read_file',
    kind: 'tool',
    target: toolById.s3?.target ?? '',
    start: 8.8,
    duration: 0.9,
    input: toolById.s3?.input ?? '',
    output: toolById.s3?.output ?? '',
  },
  {
    id: 's4',
    name: toolById.s4?.name ?? 'create_artifact',
    kind: 'tool',
    target: toolById.s4?.target ?? '',
    start: 9.8,
    duration: 1.3,
    input: toolById.s4?.input ?? '',
    output: toolById.s4?.output ?? '',
  },
  {
    id: 'rs',
    name: 'respond',
    kind: 'model',
    target: 'Compose answer',
    start: 11.1,
    duration: 0.7,
    input: 'model: analyst-large\ninputs: result_7f3c, pipeline_export_sep.xlsx',
    output: '412 output tokens · 1 artifact reference',
  },
];
