import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Grid2x2,
  Layers,
  Monitor,
  Moon,
  Pencil,
  RotateCw,
  Search,
  Sparkles,
  Square,
  Sun,
} from 'lucide-react';
import { BOTS, COLLECTIONS, getBotById } from './species/index.ts';
import type { BotAction, BotCollection, BotSpecies } from './engine/types.ts';
import { renderSliceThumbnail } from './engine/rasterizer.ts';
import { VoxelBotAvatar } from './voxel-bot-avatar.tsx';

const ACTIONS: { id: BotAction; label: string }[] = [
  { id: 'idle', label: 'Idle' },
  { id: 'thinking', label: 'Thinking' },
  { id: 'coding', label: 'Coding' },
  { id: 'searching', label: 'Searching' },
  { id: 'talking', label: 'Talking' },
  { id: 'celebrate', label: 'Done' },
  { id: 'error', label: 'Error' },
  { id: 'sleeping', label: 'Sleep' },
];

type FilterTab = 'all' | BotCollection;
type StudioView = 'grid' | 'stage' | 'mockup';

interface MockAgentSlot {
  id: string;
  name: string;
  role: string;
  time: string;
  defaultBotId: string;
  activeAction: BotAction;
  routine: string;
  tools: string[];
}

const MOCK_AGENTS: MockAgentSlot[] = [
  {
    id: 'maus',
    name: 'Maus',
    role: 'Chief of Staff',
    time: '6:12',
    defaultBotId: 'orbkin',
    activeAction: 'searching',
    routine: 'Routine · Flight watch · ran today 6:12 AM',
    tools: [
      'weather.forecast → Denver',
      'calendar.read → Sept 17',
      'united.flight_status → UA 1482',
    ],
  },
  {
    id: 'scout',
    name: 'Scout',
    role: 'Researcher',
    time: 'Tue',
    defaultBotId: 'toadling',
    activeAction: 'thinking',
    routine: 'Routine · Weekly digest · ran Tue 9:00 AM',
    tools: [
      'web.search → sprite stacking perf',
      'notes.append → architecture.md',
      'summary.draft → 4 highlights',
    ],
  },
  {
    id: 'forge',
    name: 'Forge',
    role: 'Engineer',
    time: 'Tue',
    defaultBotId: 'keycapling',
    activeAction: 'coding',
    routine: 'Task · CI fix · ran Tue 4:18 PM',
    tools: [
      'repo.grep → rasterizer.ts',
      'tests.run → 42 passed',
      'git.diff → +18 -6 lines',
    ],
  },
  {
    id: 'pixel',
    name: 'Pixel',
    role: 'Designer',
    time: 'Mon',
    defaultBotId: 'cloudbeat',
    activeAction: 'talking',
    routine: 'Task · Avatar polish · ran Mon 2:40 PM',
    tools: [
      'palette.check → dark contrast OK',
      'canvas.scale → integer DPR lock',
      'preview.export → 16 companions',
    ],
  },
];

function SliceCard({
  species,
  partKey,
  z,
  label,
  darkMode,
}: {
  species: BotSpecies;
  partKey: string;
  z: number;
  label: string;
  darkMode: boolean;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    const part = species.parts[partKey];
    if (!canvas || !part) return;
    renderSliceThumbnail(canvas, part, species.palette, z, darkMode);
  }, [species, partKey, z, darkMode]);

  return (
    <div className="slice-thumb">
      <div className="slice-thumb-box">
        <canvas ref={ref} className="slice-thumb-canvas" />
      </div>
      <span className="slice-thumb-label">{label}</span>
    </div>
  );
}

export function BotStudioApp() {
  const [view, setView] = useState<StudioView>('grid');
  const [collectionTab, setCollectionTab] = useState<FilterTab>('all');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [action, setAction] = useState<BotAction>('idle');
  const [autoSpin, setAutoSpin] = useState(false);
  const [showSlices, setShowSlices] = useState(false);
  const [sliceSeparation, setSliceSeparation] = useState(0.62);
  const [darkMode, setDarkMode] = useState(false);
  const [frameMs, setFrameMs] = useState(0.4);
  const [pokeCount, setPokeCount] = useState(0);

  const [mockAgentId, setMockAgentId] = useState('maus');
  const [mockRunning, setMockRunning] = useState(true);
  const [mockAssignments, setMockAssignments] = useState<Record<string, string>>({
    maus: 'orbkin',
    scout: 'toadling',
    forge: 'keycapling',
    pixel: 'cloudbeat',
  });

  const bot = BOTS[selectedIndex];

  const handleSelectBot = useCallback((idx: number) => {
    setSelectedIndex((idx + BOTS.length) % BOTS.length);
    setAction('idle');
    setPokeCount(0);
  }, []);

  useEffect(() => {
    if (view !== 'stage') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') handleSelectBot(selectedIndex - 1);
      if (e.key === 'ArrowRight') handleSelectBot(selectedIndex + 1);
      if (e.key === 'Escape') setView('grid');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [view, selectedIndex, handleSelectBot]);

  const handleFrameTime = useCallback((ms: number) => {
    setFrameMs(ms);
  }, []);

  const handlePoke = useCallback(() => {
    setPokeCount((c) => c + 1);
  }, []);

  const visibleCollections =
    collectionTab === 'all' ? COLLECTIONS : COLLECTIONS.filter((c) => c.id === collectionTab);

  const siblingBots = BOTS.filter((b) => b.collection === bot.collection).slice(0, 4);
  const activeMock = MOCK_AGENTS.find((a) => a.id === mockAgentId) ?? MOCK_AGENTS[0];
  const activeMockBot = getBotById(mockAssignments[activeMock.id] ?? activeMock.defaultBotId);

  return (
    <div
      className={`studio-root ${darkMode || view === 'mockup' ? 'is-dark' : 'is-light'}`}
      style={
        { '--bot-accent': bot.accent, '--bot-accent-soft': bot.accentSoft } as React.CSSProperties
      }
    >
      <header className="studio-header">
        <button type="button" className="studio-brand" onClick={() => setView('grid')}>
          <span className="brand-dot" />
          <span className="brand-name">NodDex</span>
          <span className="brand-pill">16 Original Bots</span>
        </button>

        <div className="header-actions">
          <div className="perf-chip" title="Software voxel rasterizer frame time">
            <Cpu size={13} />
            <span>{frameMs.toFixed(1)} ms/frame · 0 imgs</span>
          </div>

          <button
            type="button"
            className={`header-btn ${view === 'mockup' ? 'is-active' : ''}`}
            onClick={() => setView((v) => (v === 'mockup' ? 'grid' : 'mockup'))}
          >
            <Monitor size={15} />
            <span>{view === 'mockup' ? 'Exit UI preview' : 'Preview in your UI'}</span>
          </button>

          {view !== 'mockup' && (
            <button
              type="button"
              className="header-btn"
              onClick={() => setDarkMode((d) => !d)}
              aria-label="Toggle theme"
            >
              {darkMode ? <Sun size={15} /> : <Moon size={15} />}
              <span>{darkMode ? 'Paper' : 'Dark'}</span>
            </button>
          )}

          <button
            type="button"
            className="header-btn"
            onClick={() => setView((v) => (v === 'stage' ? 'grid' : 'stage'))}
          >
            <Grid2x2 size={15} />
            <span>{view === 'stage' ? 'All 16 bots' : 'Open stage'}</span>
          </button>
        </div>
      </header>

      {view === 'mockup' ? (
        <main className="mockup-main">
          <div className="mockup-shell">
            <aside className="mockup-sidebar">
              <div className="mockup-traffic">
                <span className="tl red" />
                <span className="tl yellow" />
                <span className="tl green" />
              </div>

              <div className="mockup-search">
                <Search size={14} />
                <span>Search</span>
              </div>

              <div className="mockup-section-label">BOTS</div>

              <div className="mockup-bot-list">
                {MOCK_AGENTS.map((agent) => {
                  const sp = getBotById(mockAssignments[agent.id] ?? agent.defaultBotId);
                  const isSel = agent.id === mockAgentId;
                  return (
                    <button
                      key={agent.id}
                      type="button"
                      className={`mockup-bot-row ${isSel ? 'is-selected' : ''}`}
                      onClick={() => setMockAgentId(agent.id)}
                    >
                      <div className="mockup-avatar-tile">
                        <VoxelBotAvatar
                          species={sp}
                          action={isSel && mockRunning ? agent.activeAction : 'idle'}
                          logicalWidth={44}
                          logicalHeight={44}
                          pixelZoom={1}
                          scale={1.06}
                          compact
                          staticFrame={!(isSel && mockRunning)}
                          darkMode
                          fps={18}
                        />
                      </div>
                      <div className="mockup-bot-info">
                        <span className="mockup-bot-name">{agent.name}</span>
                        <span className="mockup-role-badge">{agent.role}</span>
                      </div>
                      <span className="mockup-bot-time">{agent.time}</span>
                    </button>
                  );
                })}
              </div>
            </aside>

            <section className="mockup-thread">
              <div className="mockup-topbar">
                <div className="mockup-topbar-left">
                  <div className="mockup-header-avatar">
                    <VoxelBotAvatar
                      species={activeMockBot}
                      action={mockRunning ? activeMock.activeAction : 'idle'}
                      logicalWidth={44}
                      logicalHeight={44}
                      pixelZoom={1}
                      scale={1.06}
                      compact
                      interactive
                      darkMode
                      fps={20}
                      onFrameTime={handleFrameTime}
                    />
                  </div>
                  <span className="mockup-header-name">{activeMock.name}</span>
                  <span className="mockup-edit-btn">
                    <Pencil size={12} />
                  </span>
                </div>

                <div className="mockup-topbar-right">
                  <button
                    type="button"
                    className={`mockup-stop-btn ${mockRunning ? 'is-running' : ''}`}
                    onClick={() => setMockRunning((r) => !r)}
                  >
                    <Square size={10} fill="currentColor" />
                    <span>{mockRunning ? 'Stop' : 'Run'}</span>
                  </button>
                </div>
              </div>

              <div className="mockup-body">
                <div className="mockup-routine-meta">{activeMock.routine}</div>
                <div className="mockup-tool-pills">
                  {activeMock.tools.map((line) => (
                    <div key={line} className="mockup-tool-pill">
                      <Check size={13} className="mockup-check" />
                      <span>{line}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="mockup-picker-bar">
                <span className="mockup-picker-label">
                  Swap {activeMock.name}&apos;s bot avatar:
                </span>
                <div className="mockup-picker-row">
                  {BOTS.map((cand) => (
                    <button
                      key={cand.id}
                      type="button"
                      className={`mockup-pick-chip ${
                        activeMockBot.id === cand.id ? 'is-active' : ''
                      }`}
                      onClick={() =>
                        setMockAssignments((prev) => ({ ...prev, [activeMock.id]: cand.id }))
                      }
                      title={`${cand.num} ${cand.name}`}
                    >
                      <VoxelBotAvatar
                        species={cand}
                        action="idle"
                        logicalWidth={38}
                        logicalHeight={38}
                        pixelZoom={1}
                        scale={0.94}
                        compact
                        staticFrame
                        darkMode
                      />
                    </button>
                  ))}
                </div>
              </div>
            </section>
          </div>
        </main>
      ) : view === 'grid' ? (
        <main className="grid-main">
          <div className="grid-intro">
            <h1>Nod Bot Companion Dex</h1>
            <p>
              16 original pure-code 3D sprite-stacked voxel bots — razor-sharp 1:1 integer pixels,
              zero images, zero SVGs, full 360° spin. Click any companion to test live states.
            </p>
            <div className="collection-tabs" role="tablist" aria-label="Filter collections">
              <button
                type="button"
                role="tab"
                aria-selected={collectionTab === 'all'}
                className={`tab-pill ${collectionTab === 'all' ? 'is-active' : ''}`}
                onClick={() => setCollectionTab('all')}
              >
                All · 16
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={collectionTab === 'figurines'}
                className={`tab-pill ${collectionTab === 'figurines' ? 'is-active' : ''}`}
                onClick={() => setCollectionTab('figurines')}
              >
                Bot Figurines · 8
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={collectionTab === 'desk'}
                className={`tab-pill ${collectionTab === 'desk' ? 'is-active' : ''}`}
                onClick={() => setCollectionTab('desk')}
              >
                Cozy Desk · 8
              </button>
            </div>
          </div>

          {visibleCollections.map((col) => {
            const items = BOTS.filter((b) => b.collection === col.id);
            return (
              <section key={col.id} className="collection-section">
                <div className="collection-section-head">
                  <h2>{col.label}</h2>
                  <span>{col.subtitle}</span>
                </div>
                <div className="bot-grid">
                  {items.map((item) => {
                    const globalIdx = BOTS.findIndex((b) => b.id === item.id);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        className="bot-card"
                        style={{ '--card-accent': item.accent } as React.CSSProperties}
                        onClick={() => {
                          handleSelectBot(globalIdx);
                          setView('stage');
                        }}
                      >
                        <div className="bot-card-canvas">
                          <VoxelBotAvatar
                            species={item}
                            action="idle"
                            logicalWidth={148}
                            logicalHeight={132}
                            pixelZoom={1}
                            scale={2.55}
                            staticFrame
                            darkMode={darkMode}
                          />
                        </div>
                        <div className="bot-card-meta">
                          <div className="bot-card-title-row">
                            <span className="bot-card-num">{item.num}</span>
                            <span className="bot-card-name">{item.name}</span>
                          </div>
                          <span className="bot-card-role">{item.role}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </main>
      ) : (
        <main className="stage-main">
          <section className="stage-heading">
            <div className="stage-badges">
              <span className="stage-col-pill">
                {bot.collection === 'figurines' ? 'Bot Figurines' : 'Cozy Desk'}
              </span>
              <span className="stage-role-pill">{bot.role}</span>
            </div>
            <h1 className="stage-title">
              <span className="stage-num">{bot.num}</span> {bot.name}
            </h1>
            <p className="stage-desc">{bot.description}</p>
          </section>

          <section className="stage-viewer">
            <button
              type="button"
              className="nav-arrow"
              onClick={() => handleSelectBot(selectedIndex - 1)}
              aria-label="Previous bot"
            >
              <ChevronLeft size={20} />
            </button>

            <div className="stage-canvas-shell">
              <VoxelBotAvatar
                species={bot}
                action={action}
                logicalWidth={132}
                logicalHeight={118}
                pixelZoom={3}
                scale={2.3}
                interactive
                autoSpin={autoSpin}
                sliceSeparation={showSlices ? sliceSeparation : 0}
                darkMode={darkMode}
                fps={24}
                onPoke={handlePoke}
                onFrameTime={handleFrameTime}
                className="hero-canvas"
              />
              <div className="stage-hint">
                <span>drag to spin · tap to poke · ← / → switch</span>
                {pokeCount > 0 && <span className="poke-badge">poked ×{pokeCount}</span>}
              </div>
            </div>

            <button
              type="button"
              className="nav-arrow"
              onClick={() => handleSelectBot(selectedIndex + 1)}
              aria-label="Next bot"
            >
              <ChevronRight size={20} />
            </button>
          </section>

          <div className="dot-switcher" role="tablist" aria-label="Select bot">
            {BOTS.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={idx === selectedIndex}
                className={`dot-pill ${idx === selectedIndex ? 'is-active' : ''} ${
                  idx === 8 ? 'is-group-break' : ''
                }`}
                onClick={() => handleSelectBot(idx)}
                title={`${item.num} ${item.name}`}
              />
            ))}
          </div>

          <section className="controls-dock">
            <div className="control-group">
              {ACTIONS.map((act) => (
                <button
                  key={act.id}
                  type="button"
                  className={`ctrl-btn ${action === act.id ? 'is-active' : ''}`}
                  onClick={() => setAction(act.id)}
                >
                  {act.label}
                </button>
              ))}
              <button
                type="button"
                className={`ctrl-btn is-signature ${action === 'signature' ? 'is-active' : ''}`}
                onClick={() => setAction('signature')}
              >
                <Sparkles size={14} />
                <span>{bot.signatureLabel}</span>
              </button>
            </div>

            <div className="control-divider" />

            <div className="control-group">
              <button
                type="button"
                className={`ctrl-btn ${autoSpin ? 'is-active' : ''}`}
                onClick={() => setAutoSpin((s) => !s)}
              >
                <RotateCw size={14} />
                <span>360°</span>
              </button>
              <button
                type="button"
                className={`ctrl-btn ${showSlices ? 'is-active' : ''}`}
                onClick={() => setShowSlices((s) => !s)}
              >
                <Layers size={14} />
                <span>Slices</span>
              </button>
            </div>
          </section>

          {showSlices && (
            <section className="slices-panel">
              <div className="slices-header">
                <span className="slices-meta">2D VOXEL SLICES · {bot.totalSlices} LAYERS</span>
                <label className="slices-slider-wrap">
                  <span>Slice separation {Math.round(sliceSeparation * 100)}%</span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.02}
                    value={sliceSeparation}
                    onChange={(e) => setSliceSeparation(Number(e.target.value))}
                  />
                </label>
              </div>
              <div className="slices-strip">
                {bot.slicePreviews.map((sl) => (
                  <SliceCard
                    key={`${bot.id}-${sl.partKey}-${sl.z}`}
                    species={bot}
                    partKey={sl.partKey}
                    z={sl.z}
                    label={sl.label}
                    darkMode={darkMode}
                  />
                ))}
              </div>
            </section>
          )}

          <section className="preview-bar">
            <div className="preview-card">
              <span className="preview-label">Compact Avatar · 44px</span>
              <div className="chat-mock">
                <div className="chat-avatar-ring">
                  <VoxelBotAvatar
                    species={bot}
                    action={action}
                    logicalWidth={44}
                    logicalHeight={44}
                    pixelZoom={1}
                    scale={1.06}
                    compact
                    darkMode={darkMode}
                    fps={16}
                  />
                </div>
                <div className="chat-bubble">
                  <strong>{bot.name}</strong>
                  <span>
                    {action === 'thinking'
                      ? 'Reasoning through your repository…'
                      : action === 'coding'
                        ? 'Writing clean voxel shaders…'
                        : action === 'searching'
                          ? 'Scanning docs & references…'
                          : action === 'celebrate'
                            ? 'All checks passed! Ready to ship.'
                            : action === 'error'
                              ? 'Hit a snag — let me inspect that.'
                              : action === 'sleeping'
                                ? 'Resting until your next prompt…'
                                : 'Ready whenever you are.'}
                  </span>
                </div>
              </div>
            </div>

            <div className="preview-card">
              <span className="preview-label">Quick Switch · Static (0% CPU)</span>
              <div className="sidebar-mock">
                {siblingBots.map((item) => {
                  const globalIdx = BOTS.findIndex((b) => b.id === item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={`sidebar-bot-chip ${globalIdx === selectedIndex ? 'is-selected' : ''}`}
                      onClick={() => handleSelectBot(globalIdx)}
                    >
                      <VoxelBotAvatar
                        species={item}
                        action="idle"
                        logicalWidth={38}
                        logicalHeight={38}
                        pixelZoom={1}
                        scale={0.94}
                        compact
                        staticFrame
                        darkMode={darkMode}
                      />
                      <span className="sidebar-bot-name">{item.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </section>
        </main>
      )}
    </div>
  );
}
