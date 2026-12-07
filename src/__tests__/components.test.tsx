import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  ArtifactCard,
  BarChart,
  Breadcrumb,
  Button,
  Chip,
  CommandMenu,
  Composer,
  ConversationItem,
  DataTable,
  FileRow,
  FollowUps,
  Icon,
  IconButton,
  KpiGrid,
  MessageHeader,
  PaneHeader,
  SearchInput,
  SectionLabel,
  SegmentedControl,
  Tabs,
  Tag,
  ThinkingBlock,
  ToolCallGroup,
  TraceSpan,
  UserMessage,
} from '../components/index.ts';

describe('Design System Components', () => {
  it('renders bundled Lucide icons including aliases without CDN scripts', () => {
    const { container } = render(
      <div>
        <Icon name="chart-column" size={18} />
        <Icon name="ellipsis" size={16} />
        <Icon name="loader-circle" size={14} spin />
        <Icon name="square-pen" size={15} />
      </div>,
    );

    const svgs = container.querySelectorAll('svg');
    expect(svgs).toHaveLength(4);
    expect(document.head.querySelectorAll('script')).toHaveLength(0);
    expect(container.querySelector('.animate-ds-spin')).toBeInTheDocument();
  });

  it('renders Button variants and IconButton accessibility attributes', async () => {
    const user = userEvent.setup();
    const onBtn = vi.fn();
    const onIcon = vi.fn();

    render(
      <div>
        <Button variant="primary" icon="plus" onClick={onBtn}>
          Publish
        </Button>
        <Button variant="secondary" disabled onClick={onBtn}>
          Disabled
        </Button>
        <IconButton
          icon="panel-right"
          label="Toggle inspector"
          active
          onClick={onIcon}
        />
      </div>,
    );

    await user.click(screen.getByRole('button', { name: 'Publish' }));
    expect(onBtn).toHaveBeenCalledTimes(1);

    const disabledBtn = screen.getByRole('button', { name: 'Disabled' });
    expect(disabledBtn).toBeDisabled();

    const iconBtn = screen.getByRole('button', { name: 'Toggle inspector' });
    expect(iconBtn).toHaveAttribute('aria-pressed', 'true');
    await user.click(iconBtn);
    expect(onIcon).toHaveBeenCalledTimes(1);
  });

  it('renders Tag, Chip, SegmentedControl, Tabs, and SearchInput interactions', async () => {
    const user = userEvent.setup();
    const onRemove = vi.fn();
    const onSeg = vi.fn();
    const onTab = vi.fn();
    const onSearch = vi.fn();

    render(
      <div>
        <Tag tone="accent">New in v3</Tag>
        <Chip kind="table" label="fct_orders" onRemove={onRemove} />
        <SegmentedControl
          options={[
            { value: 'dash', label: 'Dashboard' },
            { value: 'report', label: 'Report' },
          ]}
          value="dash"
          onChange={onSeg}
        />
        <Tabs
          items={[
            { value: 'artifact', label: 'Artifact' },
            { value: 'trace', label: 'Trace', count: 6 },
          ]}
          value="artifact"
          onChange={onTab}
        />
        <SearchInput value="" onChange={onSearch} placeholder="Search chats" />
      </div>,
    );

    expect(screen.getByText('New in v3')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Remove fct_orders' }));
    expect(onRemove).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('tab', { name: 'Report' }));
    expect(onSeg).toHaveBeenCalledWith('report');

    await user.click(screen.getByRole('tab', { name: /Trace/ }));
    expect(onTab).toHaveBeenCalledWith('trace');

    await user.type(screen.getByPlaceholderText('Search chats'), 'EMEA');
    expect(onSearch).toHaveBeenCalled();
  });

  it('ThinkingBlock auto-expands when live and auto-collapses when done', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <ThinkingBlock live duration="6s">
        Checking fiscal calendar.
      </ThinkingBlock>,
    );

    expect(screen.getByText('Thinking')).toBeInTheDocument();
    expect(screen.getByText('Checking fiscal calendar.')).toBeInTheDocument();

    rerender(
      <ThinkingBlock live={false} duration="6s">
        Checking fiscal calendar.
      </ThinkingBlock>,
    );

    expect(screen.getByText('Thought for 6s')).toBeInTheDocument();
    // Content now unmounts after the 220ms collapse transition, not synchronously.
    await waitFor(() =>
      expect(screen.queryByText('Checking fiscal calendar.')).not.toBeInTheDocument(),
    );

    await user.click(screen.getByRole('button', { name: /Thought for 6s/ }));
    expect(screen.getByText('Checking fiscal calendar.')).toBeInTheDocument();
  });

  it('ThinkingBlock without a duration reads "Thought", not "Thought for"', () => {
    render(<ThinkingBlock live={false}>Reloaded summary.</ThinkingBlock>);
    expect(screen.getByText('Thought')).toBeInTheDocument();
    expect(screen.queryByText(/Thought for/)).not.toBeInTheDocument();
  });

  it('TraceSpan without a duration renders no figure and no bar', () => {
    const { container } = render(<TraceSpan name="lookup" kind="tool" target="docs" />);
    expect(screen.getByText('lookup')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\d+\.\ds/);
    expect(container.querySelector('.bg-chart-track')).toBeNull();
  });

  it('ToolCallGroup expands row details and triggers Open in trace', async () => {
    const user = userEvent.setup();
    const onOpenTrace = vi.fn();

    render(
      <ToolCallGroup
        calls={[
          {
            id: 's2',
            name: 'run_sql',
            target: 'fct_orders ⋈ dim_accounts',
            summary: '6 rows',
            duration: '2.1s',
            status: 'done',
            input: 'SELECT 1;',
            output: '6 rows',
          },
          {
            id: 's3',
            name: 'read_file',
            target: 'pipeline.xlsx',
            status: 'running',
          },
        ]}
        onOpenTrace={onOpenTrace}
      />,
    );

    expect(screen.getByText('2 steps, running')).toBeInTheDocument();
    expect(screen.getByText('Running…')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /run_sql/ }));
    expect(screen.getByText('SELECT 1;')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Open in trace/ }));
    expect(onOpenTrace).toHaveBeenCalledWith(
      expect.objectContaining({ id: 's2', name: 'run_sql' }),
    );
  });

  it('renders MessageHeader, UserMessage, ArtifactCard, FollowUps, CommandMenu, and Composer', async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    const onFollowUp = vi.fn();
    const onSubmit = vi.fn();
    const onStop = vi.fn();
    const onRunQueued = vi.fn();

    render(
      <div>
        <MessageHeader role="user" time="10:41" />
        <UserMessage context={[{ kind: 'table', label: 'fct_orders' }]}>
          Check EMEA Q3 revenue.
        </UserMessage>
        <ArtifactCard
          type="dashboard"
          title="EMEA Q3 revenue review"
          kind="Dashboard draft"
          meta="v2"
          onOpen={onOpen}
        />
        <FollowUps items={['Drill into slipped deals']} onSelect={onFollowUp} />
        <CommandMenu
          title="Commands"
          items={[{ name: '/sql', desc: 'Write SQL', icon: 'terminal' }]}
          activeIndex={0}
        />
        <Composer
          value="Next question"
          onSubmit={onSubmit}
          running={false}
          queue={['Queued follow-up']}
          onRunQueued={onRunQueued}
          onStop={onStop}
        />
      </div>,
    );

    expect(screen.getByText('You')).toBeInTheDocument();
    expect(screen.getByText('Check EMEA Q3 revenue.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /EMEA Q3 revenue review/ }));
    expect(onOpen).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: /Drill into slipped deals/ }));
    expect(onFollowUp).toHaveBeenCalledWith('Drill into slipped deals');

    await user.click(screen.getByRole('button', { name: 'Run now' }));
    expect(onRunQueued).toHaveBeenCalledWith(0);

    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(onSubmit).toHaveBeenCalledWith('Next question');
  });

  it('renders KpiGrid, DataTable, BarChart, and Panes primitives cleanly', async () => {
    const user = userEvent.setup();
    const onToggleSchema = vi.fn();
    const onAddFile = vi.fn();

    render(
      <div>
        <PaneHeader>
          <Breadcrumb parent="Finance FY26" title="EMEA Q3 revenue review" />
        </PaneHeader>
        <SectionLabel meta="Active">Pinned</SectionLabel>
        <ConversationItem title="EMEA Q3 revenue review" active running />
        <KpiGrid
          items={[
            { label: 'EMEA revenue', value: '$41.2M', delta: '−8.4% vs Q2', trend: 'down' },
          ]}
        />
        <DataTable
          totalRow
          columns={[
            { key: 'segment', label: 'Segment' },
            { key: 'delta', label: 'Δ QoQ', align: 'right', tone: 'delta' },
          ]}
          rows={[
            { segment: 'Mid-Market', delta: '−25.5%' },
            { segment: 'Total', delta: '−8.4%' },
          ]}
        />
        <BarChart
          title="Revenue by segment"
          categories={['Enterprise', 'Mid-Market']}
          series={[
            { name: 'Q2', values: [22.1, 15.3] },
            { name: 'Q3', values: [22.0, 11.4] },
          ]}
        />
        <TraceSpan
          name="run_sql"
          kind="tool"
          target="fct_orders"
          start={6.6}
          duration={2.1}
          total={11.8}
          input="SELECT * FROM fct_orders;"
          output="6 rows"
        />
        <FileRow
          icon="folder"
          name="finance"
          expandable
          expanded={false}
          onToggle={onToggleSchema}
        />
        <FileRow
          icon="table"
          name="fct_orders"
          depth={1}
          inContext={false}
          onAdd={onAddFile}
        />
      </div>,
    );

    expect(screen.getByText('$41.2M')).toBeInTheDocument();
    expect(screen.getByText('−25.5%')).toBeInTheDocument();
    expect(screen.getByText('Revenue by segment')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /run_sql/ }));
    expect(screen.getByText('SELECT * FROM fct_orders;')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Toggle' }));
    expect(onToggleSchema).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Add to context' }));
    expect(onAddFile).toHaveBeenCalledTimes(1);
  });
});
