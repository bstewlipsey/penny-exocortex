const STORAGE_KEY = 'exocortex_nodes_v2';

const DEFAULT_SEED_NODES = [
  {
    "id": "node-a-uuid",
    "raw_parent_id": null,
    "type": "function",
    "human_layer": {
      "summary": "processOwnerOperatorOnboarding",
      "raw_notes": "Handles onboarding operations for owner-operators inside Auto Pitcher Code.gs. Performs onboarding checks, checks existing drivers, and creates network channels.",
      "spatial_pos": { "x": 100, "y": 150, "z": 0 },
      "manual_override_lock": true
    },
    "ai_layer": {
      "room_cluster": "Onboarding Module",
      "source_pointer": "Auto Pitcher/Code.gs:1220-1310",
      "status": "healthy",
      "foreground_urgency": 2,
      "helper_notes": "Main entry point for driver form submissions.",
      "edges": ["node-b-uuid"]
    }
  },
  {
    "id": "node-b-uuid",
    "raw_parent_id": "node-a-uuid",
    "type": "function",
    "human_layer": {
      "summary": "ensureDriverGuildChannel_",
      "raw_notes": "Helper function to guarantee a private thread exists under CH_DISPATCH_BOARDS, bypassing standard cold-DM or channel creation limitations.",
      "spatial_pos": { "x": 250, "y": 300, "z": 0 },
      "manual_override_lock": true
    },
    "ai_layer": {
      "room_cluster": "Discord Core",
      "source_pointer": "Auto Pitcher/Code.gs:1050-1140",
      "status": "healthy",
      "foreground_urgency": 1,
      "helper_notes": "Called during onboarding or updates to verify/provision a secure driver channel.",
      "edges": ["node-a-uuid", "node-c-uuid"]
    }
  },
  {
    "id": "node-c-uuid",
    "raw_parent_id": "node-b-uuid",
    "type": "sheet_table",
    "human_layer": {
      "summary": "Active_Drivers",
      "raw_notes": "Persistent datasheet schema representing all onboarded active drivers, tracking status, phone, CDL expirations, and private channel thread IDs.",
      "spatial_pos": { "x": 400, "y": 450, "z": 0 },
      "manual_override_lock": true
    },
    "ai_layer": {
      "room_cluster": "Persistence",
      "source_pointer": "Auto Pitcher/Code.gs:50-55",
      "status": "healthy",
      "foreground_urgency": 1,
      "helper_notes": "Critical sheet tab used for looking up Driver profiles on incoming webhook requests.",
      "edges": ["node-b-uuid"]
    }
  }
];

const DEFAULT_GEMINI_KEY = '';
const DEFAULT_FIREBASE_DB_URL = '';
const OWNER_FIREBASE_UID = '';

function getRtdbNamespace() {
  const auth = typeof getFirebaseAuthState === 'function' ? getFirebaseAuthState() : null;
  const uid = auth && auth.uid ? String(auth.uid).trim() : '';
  if (!uid || uid === OWNER_FIREBASE_UID) return '/exocortex_v36';
  return `/users/${encodeURIComponent(uid)}`;
}

const CONSOLE_BRIDGE_STORAGE_KEY = 'exocortex_console_v4';

function isConsoleBridgeEnabled() {
  return Boolean(typeof window !== 'undefined' && window.ExocortexEngine);
}

function saveLocalConsoleStateBridge(cState) {
  if (!isConsoleBridgeEnabled() || !cState) return;
  try {
    state.console_state = window.ExocortexEngine.ensureConsoleState(cState);
    localStorage.setItem(CONSOLE_BRIDGE_STORAGE_KEY, JSON.stringify(state.console_state));
  } catch (_) {}
}

function loadLocalConsoleStateBridge() {
  if (!isConsoleBridgeEnabled()) return null;
  try {
    const raw = JSON.parse(localStorage.getItem(CONSOLE_BRIDGE_STORAGE_KEY) || 'null');
    if (raw) {
      state.console_state = window.ExocortexEngine.ensureConsoleState(raw);
      return state.console_state;
    }
  } catch (_) {}
  state.console_state = window.ExocortexEngine.createInitialConsoleState();
  return state.console_state;
}

async function consoleServerFetch(path, options = {}) {
  const baseUrl = getServerBaseUrl(state.active_project_id);
  const token = typeof getValidFirebaseIdToken === 'function' ? await getValidFirebaseIdToken() : null;
  const headers = Object.assign({}, options.headers || {});
  if (token) headers['Authorization'] = `Bearer ${token}`;
  return fetch(`${baseUrl}${path}`, Object.assign({}, options, { headers }));
}

function projectConsoleStateToVisualNodes(rawConsoleState) {
  if (!isConsoleBridgeEnabled()) return [];
  const Engine = window.ExocortexEngine;
  const cState = Engine.ensureConsoleState(rawConsoleState || state.console_state);
  state.console_state = cState;
  const activePid = String(cState.active_project_id || 'all');
  const scope = Engine.getProjectScope(cState, activePid);
  const pull = Engine.computeCompletionPull(cState, { project_id: activePid });
  const urgByRoom = new Map((pull.ranked || []).map(item => [item.room_id, item]));
  state.console_completeness = Engine.analyzeOperationalCompleteness(cState, { project_id: activePid });
  state.console_completion_pull = pull;

  if (activePid && activePid !== 'all') {
    state.active_project_id = activePid;
    try { localStorage.setItem('exocortex_active_project', activePid); } catch (_) {}
  }

  const rooms = Object.values(cState.rooms || {}).filter(r => {
    if (!r || r.state === 'STALE' || r.kind === 'method') return false;
    if (r.id === 'room-general' && scope.room_ids.size > 1) return false;
    return scope.is_all || scope.room_ids.has(r.id);
  });

  const msgs = Array.isArray(cState.messages) ? cState.messages : [];
  const edges = Array.isArray(cState.edges) ? cState.edges : [];
  const projected = rooms.map((room, idx) => {
    const urg = urgByRoom.get(room.id) || { score: 3, label: 'Open Topic', reason: '' };
    const lv = room.lean_verification && typeof room.lean_verification === 'object' ? room.lean_verification : null;
    const realVerified = Boolean(lv && lv.status === 'VERIFIED' && lv.backend === 'lean4' && Number(lv.exit_code || 0) === 0);
    const leanCode = String((lv && lv.lean_code) || '');
    const leanStatus = realVerified ? 'verified' : (lv && lv.status === 'FAILED' ? 'lean_logic_fail' : (leanCode.trim() ? 'draft' : 'na'));
    const steText = (lv && lv.ste_back_translation && lv.ste_back_translation.ste_sentence)
      || (leanCode.trim() ? (Engine.translateLeanToSteDeterministic(leanCode).ste_sentence || '') : '');

    const roomEdges = Array.from(new Set(
      edges
        .filter(e => e && e.status !== 'declined' && (e.source_id === room.id || e.target_id === room.id))
        .map(e => (e.source_id === room.id ? e.target_id : e.source_id))
        .filter(id => id && id !== room.id && rooms.some(x => x.id === id))
    ));
    const contradictEdges = edges
      .filter(e => e && e.status === 'approved' && e.type === 'CONTRADICTS' && (e.source_id === room.id || e.target_id === room.id))
      .map(e => (e.source_id === room.id ? e.target_id : e.source_id));

    const roomMsgs = msgs
      .filter(m => m && m.room_id === room.id)
      .slice(-24)
      .map(m => ({
        role: m.role === 'assistant' ? 'ai' : 'user',
        text: String(m.text || ''),
        seq: m.seq,
        ts: m.ts,
        images: [],
        files: []
      }));

    const rulesSummary = Array.isArray(room.rules) && room.rules.length
      ? room.rules.filter(x => x && x.status !== 'retired').map(x => `• ${x.directive} (Reason: ${x.reason})`).join('\n')
      : '';
    const rawNotes = [room.body || room.subject || '', rulesSummary].filter(Boolean).join('\n\n');

    return {
      id: room.id,
      node_id: room.id,
      project_id: room.project_id || activePid,
      raw_parent_id: room.parent_room_id && room.parent_room_id !== 'room-general' ? room.parent_room_id : null,
      type: 'room',
      room_cluster: room.title,
      resolved: room.state === 'VERIFIED_COLLAPSED',
      urgency: urg.score,
      aiUrgencyScore: urg.score,
      conflict_reason: room.state === 'CONTESTED' ? (urg.reason || 'Active clash requires resolution.') : null,
      contradicts_ids: contradictEdges,
      logic_contract: room.logic_contract || { if_inputs: [], do_action: '', then_outputs: [] },
      rules: room.rules || [],
      human_notes: rawNotes,
      ai_explanation: room.subject || '',
      lean_code: leanCode,
      lean_check: {
        status: realVerified ? 'VERIFIED' : (lv && lv.status === 'FAILED' ? 'FAILED' : (leanCode.trim() ? 'PRECHECK_ONLY' : 'UNCHECKED')),
        backend: lv ? (lv.backend || '') : '',
        lean_version: lv ? (lv.lean_version || '') : '',
        ste_back_translation: steText ? { ste_sentence: steText } : null,
        errors: lv && Array.isArray(lv.diagnostics) ? lv.diagnostics : [],
        symbols: []
      },
      human_layer: {
        summary: room.title,
        raw_notes: rawNotes || room.subject || room.title,
        spatial_pos: { x: 160 + (idx % 4) * 230, y: 120 + Math.floor(idx / 4) * 190, z: 0 },
        manual_override_lock: true
      },
      ai_layer: {
        room_cluster: room.title,
        source_pointer: room.derived_from_id ? `derived:${room.derived_from_id}` : 'exocortex_console.json',
        code_snippet: (room.output_artifact && room.output_artifact.code) || '',
        status: room.state === 'CONTESTED' ? 'spec_conflict' : 'healthy',
        foreground_urgency: urg.score,
        helper_notes: room.subject || '',
        edges: roomEdges
      },
      tri_modal: {
        human_text: room.subject || room.title,
        ai_logic: room.subject || '',
        lean_code: leanCode,
        lean_status: leanStatus
      },
      verify_emotion: {
        status: realVerified ? 'PASS' : (room.state === 'CONTESTED' ? 'NEEDS_HUMAN' : 'PENDING'),
        urgency_score: urg.score
      },
      chat_history: roomMsgs,
      sync_meta: {
        updated_at: room.updated_at || cState.updated_at || new Date().toISOString(),
        device_id: state.device_id || 'pc',
        origin_source: 'console_bridge'
      }
    };
  });

  state.nodes = projected;
  state.pendingProposals = (cState.proposals || [])
    .filter(p => p && p.status === 'pending' && (scope.is_all || scope.room_ids.has(p.room_id)))
    .map(p => ({
      id: p.id,
      isConsoleProposal: true,
      consoleProposalId: p.id,
      type: p.kind || 'console_proposal',
      targetNodeId: p.room_id,
      proposedValue: p.title || '',
      reason: p.detail || '',
      status: 'pending'
    }));

  if (cState.active_room_id && projected.some(n => n.id === cState.active_room_id)) {
    state.active_focus = cState.active_room_id;
    state.activeFocusNodeId = cState.active_room_id;
    if (!state.zone_pinned_id || !projected.some(n => n.id === state.zone_pinned_id)) {
      state.zone_pinned_id = cState.active_room_id;
    }
  } else if (projected.length && (!state.active_focus || !projected.some(n => n.id === state.active_focus))) {
    state.active_focus = projected[0].id;
    state.activeFocusNodeId = projected[0].id;
    state.zone_pinned_id = projected[0].id;
  }

  ensureAllNodesV32();
  if (typeof syncProjectSpaceChartAndGoalRooms === 'function') {
    syncProjectSpaceChartAndGoalRooms(state.active_project_id);
  }
  return projected;
}

function getEffectiveGeminiKey() {
  return (localStorage.getItem('exocortex_gemini_key') || DEFAULT_GEMINI_KEY || '').trim();
}

const FALLBACK_MODELS = [
  { id: 'gemini-flash-latest', displayName: 'Gemini Flash Latest' },
  { id: 'gemini-2.5-flash', displayName: 'Gemini 2.5 Flash' },
  { id: 'gemini-2.5-pro', displayName: 'Gemini 2.5 Pro' }
];

let state = {
  nodes: [],
  active_project_id: localStorage.getItem('exocortex_active_project') || 'Auto_Pitcher',
  device_id: localStorage.getItem('exocortex_device_id') || 'pc',
  active_focus: null,
  activeFocusNodeId: null,
  focusNodeId: null,
  focus_context_state: {
    active_focus_id: null,
    why_here_reason: 'Pick a focus card or send a note in Zone to begin.',
    active_room_id: 'ALL'
  },
  last_ai_web_event: {
    ts: null,
    action: 'Idle',
    nodeId: null,
    summary: 'Waiting for AI activity'
  },
  selected_focus_ids: [],
  lastLayoutTrigger: 'initial_load',
  suggestedFocusNodeId: null,
  lastFocusTransition: null,
  pendingFocusShiftPrompt: null,
  lastDeletedNodeSnapshot: null,
  deletedArchive: (() => {
    try { return JSON.parse(localStorage.getItem('exocortex_deleted_archive') || '[]'); } catch (e) { return []; }
  })(),
  edgeRecords: [],
  pendingProposals: [],
  staging_nodes: [],
  staged_patches: [],
  pending_p_bridges: [],
  declined_debate_queue: [],
  seed_intake_session: null,
  compiler_include_quarantined: false,
  mobile_active_pillar: localStorage.getItem('exocortex_mobile_pillar') || 'body',
  chat_processing: { active: false, label: '', startedAt: 0 },
  merged_spec_clusters: [],
  raw_archive: "",
  auto_place_mode: false,
  explain_mode: false,
  what_if_bridge_active: false,
  what_if_target_project: 'Sandbox_Compare_B',
  ghost_edges: [],
  available_models: (() => {
    try { return JSON.parse(localStorage.getItem('exocortex_available_models') || '[]'); } catch (e) { return []; }
  })(),
  model_fast: localStorage.getItem('exocortex_model_fast') || 'gemini-flash-latest',
  model_strong: localStorage.getItem('exocortex_model_strong') || 'gemini-2.5-pro',
  typingTimer: null,
  is_splitting: false,
  drag: { active: false, nodeId: null, startX: 0, startY: 0, origX: 0, origY: 0, moved: false, hoverNodeId: null },
  problem_filter_active: false,
  temp_proximity_tether: null,
  zone_room_filter: 'ALL',
  zone_search: '',
  zone_urgent_only: false,
  rooms_search_all_rooms: true,
  zone_pinned_id: localStorage.getItem('exocortex_zone_pinned_id') || null,
  zone_temp_focus_id: localStorage.getItem('exocortex_zone_temp_focus_id') || null,
  temp_focus_id: localStorage.getItem('exocortex_zone_temp_focus_id') || null,
  skipped_node_ids: [],
  summation_goal: null,
  project_summation_goals: {},
  goal_rooms: [],
  web_room_edges: [],
  active_focus_room_id: null,
  sticky_focus: { room_id: null, node_id: localStorage.getItem('exocortex_zone_pinned_id') || null },
  inspected_selection: { room_id: null, node_id: null },
  room_screen_lens: 'focus',
  raw_room_nodes_expanded: {},
  server_state_hash: null,
  web_nested_zoom_out: false,
  sidebar_tree_order: 'logical',
  sidebar_show_archived: false,
  collapsed_room_clusters: {},
  hide_lean_panel: true,
  hide_yaml_panel: true,
  capture_chat_collapsed: false,
  hovered_boundary_pointer: null,
  zone_topic_locked: false,
  zone_connectors_expanded: false,
  grill_mode: true,
  show_code_in_chat: localStorage.getItem('exocortex_jargon_level') === 'tech_talk',
  settings: {
    jargon_level: localStorage.getItem('exocortex_jargon_level') || 'plain_english',
    interaction_style: 'socratic_partner'
  },
  interaction_memory: (() => {
    try {
      const saved = JSON.parse(localStorage.getItem('exocortex_interaction_memory') || 'null');
      if (saved && typeof saved === 'object') return saved;
    } catch (_) {}
    return {
      section: '§14',
      role: 'zone_learning_partner',
      style: 'socratic_partner',
      tone: 'direct_collaborative',
      format: 'concise_steps',
      jargon_level: localStorage.getItem('exocortex_jargon_level') || 'plain_english',
      preferences: [],
      notes: '',
      history: [],
      updated_at: null
    };
  })(),
  last_zone_ai_context: null,
  layer2_status_filter: 'all',
  view_mode: 'split',
  activeView: 'zone',
  user_id: localStorage.getItem('exocortex_user_id') || 'penny',
  display_name: localStorage.getItem('exocortex_display_name') || 'penny',
  syncMeta: { updatedAt: null, deviceId: 'pc', originSource: 'init' },
  cf_base_url: localStorage.getItem('exocortex_cf_url') || '',
  server_online: false,
  web_show_all: false,
  web_full_space_expanded: false,
  focus_details_open: false,
  web_mermaid_open: false,
  projects: {},
  deleted_project_ids: [],
  project_mermaid_specs: (() => {
    try { return JSON.parse(localStorage.getItem('exocortex_project_mermaid_specs') || '{}'); } catch (e) { return {}; }
  })(),
  global_audit_ledger: (() => {
    try { return JSON.parse(localStorage.getItem('exocortex_audit_ledger') || '[]'); } catch (e) { return []; }
  })(),
  last_chat_insight: null,
  chat_history: [],
  zone_global_chat: [],
  active_split_batch: [],
  edit_scope_rules: { target: 'focus_node_only', subNodesOnExplicitRequest: true, neighborImpactMode: 'flag_only', lockedAt: null },
  pending_attachments: [],
  directLogicalIds: [],
  directLogicalSectionIds: [],
  docSpiderChain: { upNodes: [], focusNode: null, downNodes: [], directLogicalNodes: [] }
};

function getConfiguredCloudflareBaseUrl(rawInput) {
  let candidate;
  if (arguments.length > 0) {
    candidate = rawInput;
  } else {
    let stored = '';
    try {
      stored = (typeof localStorage !== 'undefined' && localStorage && typeof localStorage.getItem === 'function')
        ? (localStorage.getItem('exocortex_cf_url') || '')
        : '';
    } catch (_) {
      stored = '';
    }
    candidate = (typeof state !== 'undefined' && state && state.cf_base_url) || stored || '';
  }

  if (typeof candidate !== 'string') return null;
  const trimmed = candidate.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (!parsed.hostname || parsed.username || parsed.password) return null;
    const cleanPath = (parsed.pathname && parsed.pathname !== '/')
      ? parsed.pathname.replace(/\/+$/, '')
      : '';
    const normalized = `${parsed.origin}${cleanPath}`.replace(/\/+$/, '');
    return normalized || null;
  } catch (_) {
    return null;
  }
}

function getServerBaseUrl(projectId = state.active_project_id) {
  const isLocalHost = ['localhost', '127.0.0.1', ''].includes(window.location.hostname);
  if (projectId === 'Penny_Self_Target' && isLocalHost) return 'http://localhost:3001';
  const configuredCf = getConfiguredCloudflareBaseUrl();
  if (configuredCf) return configuredCf;
  if (window.location.protocol === 'file:') return 'http://localhost:3000';
  return '';
}

function updateCloudflareEndpointUI() {
  const inputEl = document.getElementById('cf_base_url_input');
  const statusEl = document.getElementById('cf_endpoint_status');
  const configured = getConfiguredCloudflareBaseUrl();
  if (inputEl && inputEl.value !== (configured || '')) inputEl.value = configured || '';
  if (statusEl) {
    const activeOrigin = configured || (window.location.protocol !== 'file:' ? window.location.origin : 'http://localhost:3000');
    const isHttps = activeOrigin.startsWith('https://');
    statusEl.textContent = isHttps ? `🔒 HTTPS: ${activeOrigin}` : `Local: ${activeOrigin}`;
    statusEl.style.color = isHttps ? 'var(--success)' : 'var(--text-muted)';
  }
}

function saveCloudflareEndpoint() {
  const inputEl = document.getElementById('cf_base_url_input');
  const raw = (inputEl ? inputEl.value : '').trim();
  if (!raw) {
    resetCloudflareEndpoint();
    return;
  }
  const normalized = getConfiguredCloudflareBaseUrl(raw);
  if (!normalized) {
    alert('Please enter a valid Cloudflare HTTP(S) URL (e.g., https://your-tunnel.trycloudflare.com)');
    return;
  }
  state.cf_base_url = normalized;
  localStorage.setItem('exocortex_cf_url', normalized);
  updateCloudflareEndpointUI();
  probeServerAndLoadSession();
  loadNodes().then(() => renderAll());
}

function resetCloudflareEndpoint() {
  state.cf_base_url = '';
  localStorage.removeItem('exocortex_cf_url');
  updateCloudflareEndpointUI();
  probeServerAndLoadSession();
  loadNodes().then(() => renderAll());
}

function updateUserBadgeUI() {
  const badgeEl = document.getElementById('active_user_badge');
  if (badgeEl) {
    const name = state.display_name || state.user_id || 'penny';
    badgeEl.textContent = `👤 ${name}`;
  }

function updateActiveUrlDisplayUI(discoveredUrl) {
  const codeEl = document.getElementById('cf_active_url_text');
  if (!codeEl) return;
  const configured = getConfiguredCloudflareBaseUrl();
  const currentOrigin = (window.location.protocol !== 'file:') ? window.location.origin : '';
  const activeUrl = configured || discoveredUrl || currentOrigin || 'http://localhost:3000';
  codeEl.textContent = activeUrl;
}

function copyActiveCloudflareUrl() {
  const codeEl = document.getElementById('cf_active_url_text');
  const btn = document.getElementById('btn_copy_cf_url');
  const text = codeEl ? codeEl.textContent.trim() : '';
  if (!text || text === '...') return;
  const flash = () => {
    if (btn) {
      const orig = btn.textContent;
      btn.textContent = '✅ Copied!';
      btn.style.background = '#15803D';
      setTimeout(() => {
        btn.textContent = orig;
        btn.style.background = '#2563EB';
      }, 1800);
    }
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(flash).catch(() => {
      prompt('Copy Tunnel URL:', text);
    });
  } else {
    prompt('Copy Tunnel URL:', text);
  }
}

}

function getDeletedNodeIdsSet() {
  try {
    return new Set(JSON.parse(localStorage.getItem('exocortex_deleted_ids') || '[]'));
  } catch (_) {
    return new Set();
  }
}

function markNodeDeletedId(id) {
  if (!id) return;
  const set = getDeletedNodeIdsSet();
  set.add(id);
  try {
    localStorage.setItem('exocortex_deleted_ids', JSON.stringify(Array.from(set)));
  } catch (_) {}
}

function isContaminatedSeedInPenny(node, projectId) {
  if (projectId !== 'Penny_Self_Target' || !node) return false;
  if (['node-a-uuid', 'node-b-uuid', 'node-c-uuid'].includes(node.id)) return true;
  const src = String(node.ai_layer?.source_pointer || '');
  return src.startsWith('Auto Pitcher/');
}

function getProjectNodes(projectId = state.active_project_id) {
  const deleted = getDeletedNodeIdsSet();
  return (state.nodes || []).filter(n => {
    if (!n || n.archived || n.node_type === 'archived' || deleted.has(n.id)) return false;
    if ((n.project_id || 'Auto_Pitcher') !== projectId) return false;
    if (isContaminatedSeedInPenny(n, projectId)) return false;
    return true;
  });
}

// Initialize app
window.addEventListener('DOMContentLoaded', async () => {
  setupListeners();
  setupDragListeners();
  
  // Only load local key if non-empty (hardcoded keys removed for public Firebase Hosting safety)
  if (!localStorage.getItem('exocortex_gemini_key') && DEFAULT_GEMINI_KEY) {
    localStorage.setItem('exocortex_gemini_key', DEFAULT_GEMINI_KEY);
  }
  updateGeminiKeyStatusUI();
  if (typeof updateZoneAiStatusPill === 'function') updateZoneAiStatusPill();
  const webScopeBtn = document.getElementById('btn_web_scope');
  if (webScopeBtn) {
    webScopeBtn.textContent = state.web_show_all ? '🌐 Show Whole Map' : '🎯 Focus: Nearby';
    webScopeBtn.classList.toggle('active', true);
  }
  const brainDumpEl = document.getElementById('raw_input');
  if (brainDumpEl && localStorage.getItem('penny_brain_dump')) {
    brainDumpEl.value = localStorage.getItem('penny_brain_dump');
  }
  if (typeof populateProjectSwitcherDropdown === 'function') populateProjectSwitcherDropdown();
  const projSel = document.getElementById('project_switcher');
  if (projSel) projSel.value = state.active_project_id;
  updateDeviceIdUI();
  updateUserBadgeUI();
  updateCloudflareEndpointUI();
  populateModelSelectors();
  if (typeof setJargonLevel === 'function') {
    setJargonLevel(state.settings?.jargon_level || 'plain_english', { skipRender: true, skipPersist: true });
  }
  if (typeof initZoneHighlightExplainer === 'function') {
    initZoneHighlightExplainer();
  }
  if (typeof setMobileActivePillar === 'function') {
    setMobileActivePillar(state.mobile_active_pillar || 'body', { skipRender: true, skipPersist: true });
  }
  window.addEventListener('resize', () => {
    if (typeof dockZoneComposerForViewport === 'function') dockZoneComposerForViewport();
  });
  const isMobile = window.innerWidth <= 768;
  if (isMobile && !localStorage.getItem('exocortex_device_id')) {
    state.device_id = 'mobile';
    localStorage.setItem('exocortex_device_id', 'mobile');
    updateDeviceIdUI();
  }
  const savedMode = localStorage.getItem('exocortex_view_mode');
  const initialView = (savedMode === 'web') ? 'web' : 'rooms';
  switchExocortexView(initialView, { persist: false, render: false });
  if (typeof bootstrapFirebaseHostingConfig === 'function') {
    await bootstrapFirebaseHostingConfig();
  }
  await loadNodes();
  const cloudState = await pullCloudStateFromFirebase();
  if (typeof pullCloudSettingsFromFirebase === 'function') {
    await pullCloudSettingsFromFirebase();
  }
  if (cloudState && cloudState.active_project_id && cloudState.active_project_id !== state.active_project_id) {
    state.active_project_id = cloudState.active_project_id;
    localStorage.setItem('exocortex_active_project', state.active_project_id);
    if (projSel) projSel.value = state.active_project_id;
  }
  if (cloudState && cloudState.jargon_level && !localStorage.getItem('exocortex_jargon_level')) {
    setJargonLevel(cloudState.jargon_level, { skipRender: true, skipCloudPush: true });
  }
  const restoredSession = await probeServerAndLoadSession();
  if (window.__PENNY_EMBEDDED_STATE__ && Array.isArray(window.__PENNY_EMBEDDED_STATE__.nodes) && window.__PENNY_EMBEDDED_STATE__.nodes.length) {
    state.nodes = window.__PENNY_EMBEDDED_STATE__.nodes;
    if (window.__PENNY_EMBEDDED_STATE__.active_project_id) state.active_project_id = window.__PENNY_EMBEDDED_STATE__.active_project_id;
  }
  normalizeCanvasCoordinates();
  ensureAllNodesV32();
  evaluatePredictiveBlindSpots();
  const projNodes = getProjectNodes();
  if (restoredSession && restoredSession.activeFocusNodeId && projNodes.some(n => n.id === restoredSession.activeFocusNodeId)) {
    state.active_focus = restoredSession.activeFocusNodeId;
    state.activeFocusNodeId = restoredSession.activeFocusNodeId;
    state.zone_pinned_id = restoredSession.activeFocusNodeId;
  }
  if (state.active_focus && !projNodes.some(n => n.id === state.active_focus)) {
    state.active_focus = null;
  }
  if (state.zone_pinned_id && !projNodes.some(n => n.id === state.zone_pinned_id)) {
    state.zone_pinned_id = null;
  }
  if (typeof populateProjectSwitcherDropdown === 'function') populateProjectSwitcherDropdown();
  if (typeof hydrateGlobalAuditLedgerFromNodes === 'function') hydrateGlobalAuditLedgerFromNodes();
  if (typeof renderAuditLedgerPanel === 'function') renderAuditLedgerPanel();
  initCanvas();
  if (typeof stepWebAiLayout === 'function') {
    stepWebAiLayout('initial_load', { skipSync: true, skipRender: true });
  }
  renderAll();
  if (typeof startFirebaseLiveSyncLoop === 'function') startFirebaseLiveSyncLoop();
  if (typeof startLiveServerEventStream === 'function') startLiveServerEventStream();
  if (typeof initMovableWorkspaceWindows === 'function') initMovableWorkspaceWindows();
});

async function persistSessionState(originSource = 'mobile_view_switch') {
  if (typeof isHostedOnFirebase === 'function' && isHostedOnFirebase()) return;
  const baseUrl = getServerBaseUrl(state.active_project_id);
  const nowIso = new Date().toISOString();
  const meta = {
    updatedAt: nowIso,
    deviceId: state.device_id || 'mobile',
    userId: state.user_id || 'penny',
    originSource
  };
  state.syncMeta = meta;
  const payload = {
    projectId: state.active_project_id,
    activeView: state.activeView || state.view_mode || 'zone',
    activeFocusNodeId: state.activeFocusNodeId || state.active_focus || null,
    deviceId: state.device_id || 'mobile',
    syncMeta: meta
  };
  try {
    const res = await fetch(`${baseUrl}/api/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (res.ok) {
      const data = await res.json();
      if (data && data.userId) {
        state.user_id = data.userId;
        state.display_name = data.displayName || data.userId;
        localStorage.setItem('exocortex_user_id', state.user_id);
        localStorage.setItem('exocortex_display_name', state.display_name);
        updateUserBadgeUI();
      }
      updateSyncStatusUI(true);
      return data.session || null;
    }
  } catch (err) {
    console.warn('[Session Sync] Offline or unreachable:', err.message);
  }
  return null;
}

async function probeServerAndLoadSession() {
  if (typeof isHostedOnFirebase === 'function' && isHostedOnFirebase()) {
    const authed = Boolean(getFirebaseAuthState());
    if (!authed) {
      showFirebaseLoginOverlay();
      updateSyncStatusUI(false);
      return null;
    }
    updateSyncStatusUI(true);
    return null;
  }
  const baseUrl = getServerBaseUrl(state.active_project_id);
  try {
    const healthRes = await fetch(`${baseUrl}/health`);
    if (!healthRes.ok) {
      updateSyncStatusUI(false);
      return null;
    }
    const health = await healthRes.json();
    if (health) {
      if (health.userId) {
        state.user_id = health.userId;
        state.display_name = health.displayName || health.userId;
        localStorage.setItem('exocortex_user_id', state.user_id);
        localStorage.setItem('exocortex_display_name', state.display_name);
        updateUserBadgeUI();
      }
      if (health.tunnelUrl) {
        state.tunnel_url = health.tunnelUrl;
      }
      if (health.firebaseDbUrl && !localStorage.getItem('exocortex_firebase_db_url')) {
        localStorage.setItem('exocortex_firebase_db_url', health.firebaseDbUrl);
        const fbInput = document.getElementById('firebase_db_url_input');
        if (fbInput) fbInput.value = health.firebaseDbUrl;
      }
      if (health.firebaseWebApiKey) {
        localStorage.setItem('exocortex_firebase_web_api_key', health.firebaseWebApiKey);
        const keyInput = document.getElementById('firebase_web_api_key_input');
        if (keyInput) keyInput.value = health.firebaseWebApiKey;
        const modalKeyInput = document.getElementById('fb_modal_api_key');
        if (modalKeyInput && !modalKeyInput.value) modalKeyInput.value = health.firebaseWebApiKey;
      }
      if (health.isOwner && Array.isArray(health.allowedFirebaseUids)) {
        const guestRow = document.getElementById('firebase_guest_uids_row');
        const guestInput = document.getElementById('firebase_guest_uids_input');
        if (guestRow) guestRow.style.display = 'flex';
        if (guestInput) {
          const guestOnly = health.allowedFirebaseUids.filter(u => u && u !== (getFirebaseAuthState()?.uid || ''));
          guestInput.value = guestOnly.join(', ');
        }
      }
      updateActiveUrlDisplayUI(health.tunnelUrl);
      if (health.authMode === 'firebase' && health.authRequired && !health.authenticated) {
        if (!getFirebaseAuthState()) {
          showFirebaseLoginOverlay();
          updateSyncStatusUI(false);
          return null;
        }
      }
    }
    updateSyncStatusUI(true);

    const sessRes = await fetch(`${baseUrl}/api/session`);
    if (sessRes.ok) {
      const sessData = await sessRes.json();
      const session = sessData && sessData.session;
      if (session && session.activeView) {
        const isMobile = window.innerWidth <= 768;
        const targetView = (isMobile && session.activeView === 'split') ? 'zone' : session.activeView;
        switchExocortexView(targetView, { persist: false, render: false });
      }
      return session || null;
    }
  } catch (_) {
    updateSyncStatusUI(false);
  }
  return null;
}

function switchExocortexView(viewName, options = { persist: true }) {
  const raw = String(viewName || '').trim().toLowerCase();
  const aliasMap = {
    zone: 'rooms',
    room: 'rooms',
    rooms: 'rooms',
    web: 'web',
    emotion: 'rooms',
    wiki: 'rooms',
    wiki_logic: 'rooms',
    'wiki/logic': 'rooms',
    logic: 'rooms',
    split: 'rooms'
  };
  const normalized = aliasMap[raw] || 'rooms';
  const shouldPersist = options.persist !== false;
  const shouldRender = options.render !== false;

  state.view_mode = normalized;
  state.activeView = normalized;
  try { localStorage.setItem('exocortex_view_mode', normalized); } catch (_) {}

  if (typeof document !== 'undefined' && document.body) {
    document.body.classList.remove('mode-split', 'mode-zone', 'mode-spec', 'mode-web', 'mode-rooms', 'mode-emotion', 'mode-wiki');
    document.body.classList.add(`mode-${normalized}`);
    ['rooms', 'web'].forEach(m => {
      const btn = document.getElementById(`mode_btn_${m}`);
      if (btn) btn.classList.toggle('active', m === normalized);
    });
  }

  if (raw === 'zone' && options.openZoneDrawer && typeof toggleZoneCaptureDrawer === 'function') {
    toggleZoneCaptureDrawer(true);
  }

  if (normalized === 'rooms') {
    state.layer2_status_filter = 'all';
    state.zone_urgent_only = false;
  } else if (normalized === 'web') {
    if (typeof computeFocusLogicalScope === 'function') {
      computeFocusLogicalScope(state.activeFocusNodeId || state.active_focus);
    }
  }

  if (shouldRender) {
    if (typeof scheduleRender === 'function') scheduleRender('switch_view');
    else renderAll();
  }
  if (typeof dockZoneComposerForViewport === 'function') dockZoneComposerForViewport();
  if (shouldPersist) persistSessionState('mobile_view_switch');
}

function toggleZoneCaptureDrawer(forceState = null) {
  if (typeof document === 'undefined' || !document.body) return false;
  const next = typeof forceState === 'boolean'
    ? forceState
    : !document.body.classList.contains('zone-drawer-open');
  document.body.classList.toggle('zone-drawer-open', next);
  const btn = document.getElementById('btn_toggle_zone_drawer');
  if (btn) btn.textContent = next ? '💬 Zone Capture ▴' : '💬 Zone Capture ▾';
  return next;
}

function normalizeJargonLevel(level) {
  const raw = String(level || '').trim().toLowerCase();
  if (raw === 'plain' || raw === 'plain_english') return 'plain_english';
  if (raw === 'balanced') return 'balanced';
  if (raw === 'tech' || raw === 'tech_talk') return 'tech_talk';
  return 'plain_english';
}

function getJargonLevel() {
  const lvl = (state.settings && state.settings.jargon_level) || localStorage.getItem('exocortex_jargon_level') || 'plain_english';
  return normalizeJargonLevel(lvl);
}

function setJargonLevel(level, opts = {}) {
  const normalized = normalizeJargonLevel(level);
  if (!state.settings) state.settings = {};
  state.settings.jargon_level = normalized;
  state.show_code_in_chat = normalized === 'tech_talk';
  if (!opts.skipPersist) {
    try { localStorage.setItem('exocortex_jargon_level', normalized); } catch (_) {}
    if (!opts.skipCloudPush && typeof pushCloudStateToFirebase === 'function') pushCloudStateToFirebase();
  }
  ['plain_english', 'balanced', 'tech_talk'].forEach(lvl => {
    const btn = document.getElementById(`jargon_btn_${lvl}`);
    if (btn) btn.classList.toggle('active', lvl === normalized);
  });
  if (!opts.skipRender) renderAll();
}

function _buildInteractionDirective(mem) {
  const m = mem || {};
  const prefs = Array.isArray(m.preferences) && m.preferences.length ? m.preferences.join('; ') : 'None';
  const notesPart = m.notes ? ` | Notes: ${m.notes}` : '';
  return `§14 Zone Learning-Partner Preferences — Style: ${m.style || 'socratic_partner'} | Tone: ${m.tone || 'direct_collaborative'} | Format: ${m.format || 'concise_steps'} | Jargon: ${m.jargon_level || 'plain_english'} | Preferences: ${prefs}${notesPart}`;
}

function getInteractionMemory(opts = {}) {
  if (!state.interaction_memory || typeof state.interaction_memory !== 'object') {
    state.interaction_memory = {};
  }
  const cur = state.interaction_memory;
  const jargon = typeof getJargonLevel === 'function' ? getJargonLevel() : (cur.jargon_level || 'plain_english');
  const normalized = {
    section: '§14',
    role: 'zone_learning_partner',
    style: String(cur.style || state.settings?.interaction_style || 'socratic_partner').trim(),
    tone: String(cur.tone || 'direct_collaborative').trim(),
    format: String(cur.format || 'concise_steps').trim(),
    jargon_level: normalizeJargonLevel(cur.jargon_level || jargon),
    preferences: Array.isArray(cur.preferences) ? cur.preferences.filter(Boolean).map(String) : [],
    notes: String(cur.notes || '').trim(),
    custom: (cur.custom && typeof cur.custom === 'object') ? { ...cur.custom } : {},
    history: Array.isArray(cur.history) ? cur.history.slice(-20) : [],
    updated_at: cur.updated_at || null
  };
  normalized.prompt_directive = _buildInteractionDirective(normalized);
  state.interaction_memory = normalized;
  if (!state.settings) state.settings = {};
  state.settings.interaction_style = normalized.style;
  return opts.clone ? JSON.parse(JSON.stringify(normalized)) : normalized;
}

function setInteractionStyle(styleOrPrefs, opts = {}) {
  const cur = getInteractionMemory();
  const isStr = typeof styleOrPrefs === 'string';
  const patch = isStr
    ? { style: styleOrPrefs.trim() }
    : (styleOrPrefs && typeof styleOrPrefs === 'object' ? { ...styleOrPrefs } : {});
  const extraOpts = (opts && typeof opts === 'object') ? opts : {};

  if (patch.style !== undefined && String(patch.style).trim()) {
    cur.style = String(patch.style).trim();
  }
  if (patch.tone !== undefined || extraOpts.tone !== undefined) {
    cur.tone = String(patch.tone !== undefined ? patch.tone : extraOpts.tone).trim() || cur.tone;
  }
  if (patch.format !== undefined || extraOpts.format !== undefined) {
    cur.format = String(patch.format !== undefined ? patch.format : extraOpts.format).trim() || cur.format;
  }
  if (patch.notes !== undefined || extraOpts.notes !== undefined) {
    cur.notes = String(patch.notes !== undefined ? patch.notes : extraOpts.notes).trim();
  }
  if (patch.jargon_level !== undefined || extraOpts.jargon_level !== undefined) {
    const nextJargon = normalizeJargonLevel(patch.jargon_level !== undefined ? patch.jargon_level : extraOpts.jargon_level);
    cur.jargon_level = nextJargon;
    if (typeof setJargonLevel === 'function') {
      setJargonLevel(nextJargon, { skipRender: true, skipPersist: Boolean(extraOpts.skipPersist), skipCloudPush: true });
    }
  }
  const incomingPrefs = patch.preferences !== undefined ? patch.preferences : extraOpts.preferences;
  if (Array.isArray(incomingPrefs)) {
    const merged = extraOpts.replacePreferences ? [] : cur.preferences.slice();
    incomingPrefs.forEach(p => {
      const clean = String(p || '').trim();
      if (clean && !merged.includes(clean)) merged.push(clean);
    });
    cur.preferences = merged;
  } else if (typeof incomingPrefs === 'string' && incomingPrefs.trim()) {
    const clean = incomingPrefs.trim();
    if (!cur.preferences.includes(clean)) cur.preferences.push(clean);
  }

  const reservedKeys = new Set(['style', 'tone', 'format', 'jargon_level', 'preferences', 'notes', 'section', 'role', 'history', 'updated_at', 'prompt_directive', 'custom']);
  Object.keys(patch).forEach(k => {
    if (!reservedKeys.has(k)) {
      if (!cur.custom || typeof cur.custom !== 'object') cur.custom = {};
      cur.custom[k] = patch[k];
    }
  });

  cur.updated_at = new Date().toISOString();
  cur.history = [...(cur.history || []).slice(-19), {
    ts: cur.updated_at,
    style: cur.style,
    tone: cur.tone,
    format: cur.format,
    preferences_count: cur.preferences.length
  }];
  cur.prompt_directive = _buildInteractionDirective(cur);
  state.interaction_memory = cur;
  if (!state.settings) state.settings = {};
  state.settings.interaction_style = cur.style;

  if (!extraOpts.skipPersist) {
    try { localStorage.setItem('exocortex_interaction_memory', JSON.stringify(cur)); } catch (_) {}
  }
  if (!extraOpts.skipRender && typeof renderPinnedZoneCard === 'function' && typeof document !== 'undefined') {
    try { renderPinnedZoneCard(); } catch (_) {}
  }
  return getInteractionMemory();
}

function plainEnglishifyText(text) {
  return String(text || '')
    .replace(/\bLWW\b/g, 'latest-edit-wins')
    .replace(/\bUUID\b/g, 'unique ID')
    .replace(/\bDOM\b/g, 'page layout')
    .replace(/\bAPI\b/g, 'connection')
    .replace(/\bJSON\b/g, 'saved data')
    .replace(/\bHTTP\b/g, 'web')
    .replace(/\bDAG\b/g, 'step-by-step flow')
    .replace(/\bDFS\b/g, 'loop check')
    .replace(/\bAABB\b/g, 'card spacing')
    .replace(/\b1-hop connector\(s\)/gi, 'direct link(s)')
    .replace(/\b1-hop\b/gi, 'direct')
    .replace(/\bsandbox\b/gi, 'safe test box')
    .replace(/\bschema\b/gi, 'structure')
    .replace(/\braw_anchor\b/g, 'saved original note')
    .replace(/\bDEVICE_CONFLICT\b/g, 'device sync conflict');
}

function formatAiLogicForJargon(rawLogic, node = null) {
  const lvl = typeof getJargonLevel === 'function' ? getJargonLevel() : 'plain_english';
  const raw = String(rawLogic || '').trim();
  if (!raw) return '';
  if (lvl === 'tech_talk') return raw;
  const plain = plainEnglishifyText(
    raw
      .replace(/^Logic:\s*/i, '')
      .replace(/\s*\|\|\s*Rules:\s*/gi, '. Approved rules: ')
      .replace(/\s*\|\|\s*Lean:\s*\[[^\]]*\]/gi, '')
      .replace(/\s*->\s*/g, ', then ')
      .replace(/\s*\|\s*/g, '; ')
  ).replace(/\s{2,}/g, ' ').trim();
  if (lvl === 'balanced') {
    const title = node && node.human_layer?.summary ? ` (${node.human_layer.summary})` : '';
    return `${plain}${title}`;
  }
  return plain;
}

function dockZoneComposerForViewport() {
  const composer = document.getElementById('zone_ai_chat');
  const winAiChat = document.getElementById('win_ai_chat');
  if (!composer) return;
  if (winAiChat && composer.parentElement !== winAiChat) {
    winAiChat.appendChild(composer);
  }
  composer.classList.remove('bottom-capture-docked', 'v36-floating-window');
  composer.style.left = '';
  composer.style.top = '';
  composer.style.right = '';
  composer.style.bottom = '';
  composer.style.width = '';
  composer.style.height = '';
}

function renderGlobalFocusContextPill() {
  const pill = document.getElementById('global_focus_context_pill');
  if (!pill) return;
  const selected = typeof getSelectedFocusNodes === 'function' ? getSelectedFocusNodes() : [];
  const focusNode = selected[0] || (typeof getActiveFocusNode === 'function' ? getActiveFocusNode() : null);
  const focusRoom = typeof getActiveFocusRoom === 'function' ? getActiveFocusRoom() : null;
  const currentView = (state.view_mode === 'web' || state.activeView === 'web') ? 'web' : 'rooms';
  const lensButtons = [
    { key: 'rooms', label: '🗂️ Room / Focus' },
    { key: 'web', label: '🗺️ Web Map' }
  ].map(l => `<button type="button" class="sticky-lens-btn${currentView === l.key ? ' active' : ''}" onclick="event.stopPropagation(); switchExocortexView('${l.key}')">${l.label}</button>`).join('');

  if (!focusNode && !focusRoom) {
    pill.innerHTML = `<div class="sticky-focus-main">🎯 <strong>TEMP_FOCUS_ROOM:</strong> None — tap a room or paste notes below</div><div class="sticky-focus-actions">${lensButtons}</div>`;
    renderGlobalFocusDetailsDrawer(null);
    return;
  }

  const roomTitle = sanitizeRoomDisplayText(focusRoom ? focusRoom.goal_title : (focusNode?.ai_layer?.room_cluster || focusNode?.room || 'General')) || 'General';
  const roomStatus = focusRoom ? focusRoom.status : 'PROVISIONAL_UNAPPROVED';
  const roomStats = focusRoom?.room_urgency_stats || { urgency_score: 2, max_urgency: 2, failed_lean_count: 0, unapproved_count: 0 };
  const roomZ = focusRoom && typeof focusRoom.layer_index === 'number' ? focusRoom.layer_index : 0;
  const roomStatusIcon = roomStatus === 'APPROVED_COMMITTED' ? '🟢' : (roomStatus === 'TEMP_FOCUS_ROOM' ? '🎯' : '🟡');
  const title = sanitizeRoomDisplayText(focusNode ? humanizeSymbolName(focusNode.human_layer?.summary || focusNode.id) : roomTitle);
  const badge = focusNode ? formatNodeOrRoomUrgencyBadge(focusNode) : { score: Number(roomStats.urgency_score ?? roomStats.max_urgency ?? 2) };
  const roomUrg = focusRoom ? Number(roomStats.urgency_score ?? roomStats.max_urgency ?? badge.score ?? 2) : badge.score;
  const whyText = sanitizeRoomDisplayText(sanitizeAiChatText(
    (focusNode && focusNode.conflict_reason)
    || (focusNode && focusNode.lean_check?.status === 'FAILED' ? (focusNode.lean_check.errors?.[0] || 'Check failed — needs review') : '')
    || (state.focus_context_state && state.focus_context_state.why_here_reason)
    || (focusRoom ? `${roomStatus === 'APPROVED_COMMITTED' ? 'Committed' : 'In progress'} (${(focusRoom.contained_node_ids || []).length} items)` : 'Active focus')
  ));

  const roomAnchorLabel = focusRoom
    ? `${roomStatusIcon} <strong>Room:</strong> ${escapeHtml(roomTitle)} (z:${roomZ} · ⚡${roomUrg}/10${roomStats.failed_lean_count ? ` · 🔴 ${roomStats.failed_lean_count} Lean fail` : ''}) → 🎯 <strong>Focus:</strong> ${escapeHtml(title)} → 💡 <span style="font-weight:500;">${escapeHtml(whyText.slice(0, 110))}</span>`
    : `🎯 <strong>Focus:</strong> ${escapeHtml(title)} (⚡${roomUrg}/10) → 💡 <span style="font-weight:500;">${escapeHtml(whyText.slice(0, 110))}</span>`;

  const commitRoomBtn = (focusRoom && roomStatus !== 'APPROVED_COMMITTED')
    ? `<button type="button" onclick="event.stopPropagation(); approveAndCommitGoalRoom('${focusRoom.room_id}')" style="padding:2px 8px;font-size:0.65rem;background:#15803D;color:#fff;border-radius:999px;font-weight:700;" title="Synthesize & commit Goal Room">✅ Commit Room</button>`
    : '';
  const resolvedChip = focusNode && focusNode.proposed_resolved
    ? `<button type="button" onclick="event.stopPropagation(); acceptProposedResolved('${focusNode.id}')" style="padding:2px 7px;font-size:0.65rem;background:#15803D;color:#fff;border-radius:999px;">✓ Resolve</button>`
    : '';
  const skipBtn = focusNode ? `<button type="button" class="secondary" onclick="event.stopPropagation(); skipUrgentNode('${focusNode.id}')" style="padding:2px 7px;font-size:0.64rem;border-radius:999px;" title="Skip this node and advance to the next highest-urgency item">⏭️ Next Urgent</button>` : '';
  const detailsBtn = focusNode ? `<button type="button" class="secondary" onclick="event.stopPropagation(); toggleGlobalFocusDetailsDrawer()" style="padding:2px 8px;font-size:0.65rem;border-radius:999px;">${state.focus_details_open ? '▴ Hide' : '▾ Details'}</button>` : '';
  pill.innerHTML = `<div class="sticky-focus-main" onclick="switchExocortexView('rooms')" style="cursor:pointer;">${roomAnchorLabel}</div><div class="sticky-focus-actions">${lensButtons}${commitRoomBtn}${resolvedChip}${skipBtn}${detailsBtn}</div>`;
  renderGlobalFocusDetailsDrawer(focusNode);
}

function toggleGlobalFocusDetailsDrawer() {
  state.focus_details_open = !state.focus_details_open;
  renderGlobalFocusContextPill();
}

function renderGlobalFocusDetailsDrawer(focusNode) {
  const drawer = document.getElementById('global_focus_details_drawer');
  if (!drawer) return;
  if (!state.focus_details_open || !focusNode) {
    drawer.style.display = 'none';
    drawer.innerHTML = '';
    return;
  }
  ensureV32NodeFields(focusNode);
  const eb = focusNode.emotion_breakdown || computeLiveUrgency(focusNode).emotion_breakdown || {};
  const badge = formatNodeOrRoomUrgencyBadge(focusNode);
  const drivers = Array.isArray(eb.drivers) && eb.drivers.length ? eb.drivers : ['Nominal'];
  const resolutions = Array.isArray(eb.resolution_paths) ? eb.resolution_paths : [];
  const driverChips = drivers.map(d => `<span class="emotion-driver-chip${String(d).includes('STATE_DRIFT') ? ' driver-drift' : ''}">${escapeHtml(d)}</span>`).join('');
  const resHtml = resolutions.length
    ? `<ol class="emotion-resolution-list">${resolutions.map(r => `<li>${escapeHtml(r)}</li>`).join('')}</ol>`
    : `<div style="color:var(--text-muted);">No open blockers — node is healthy.</div>`;
  drawer.style.display = 'flex';
  drawer.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
      <div><strong>🔍 Emotion Telemetry:</strong> ${badge.text} (${escapeHtml(eb.tier || 'ROOM_SCOPED')}) · State: <code>${escapeHtml(focusNode.lifecycle_state || 'RAW_INTAKE')}</code> [${escapeHtml(focusNode.sub_state || 'CHECKING')}] · Type: <code>${escapeHtml(focusNode.question_type || 'PREF')}</code></div>
      <div style="display:flex;gap:5px;flex-wrap:wrap;">
        <button type="button" class="secondary" onclick="toggleMuteFanOut('${focusNode.id}')" style="padding:2px 8px;font-size:0.66rem;">${focusNode.fan_out_muted ? '🔊 Unmute Fan-Out' : '🔇 Mute Fan-Out'}</button>
        <button type="button" onclick="handoffResolutionToZone('${focusNode.id}')" style="padding:2px 9px;font-size:0.66rem;background:#2563EB;color:#fff;font-weight:700;">🧠 Brainstorm / Resolve in Zone</button>
      </div>
    </div>
    <div class="emotion-drivers-row"><strong style="font-size:0.68rem;">Drivers:</strong> ${driverChips}</div>
    <div style="font-size:0.7rem;color:var(--text-muted);"><strong>Connection Story:</strong> ${escapeHtml(eb.connection_story || '')}</div>
    <div><strong style="font-size:0.7rem;">How to Resolve:</strong>${resHtml}</div>
  `;
}

function loadExocortexSelfBuildSpec() {
  const sampleSpec = `# Exocortex Self-Build: Mobile Sync & Jargon Control
We need a persistent 3-step Jargon Level control in the top header bar: Plain English, Balanced, and Tech Talk.

## Phase A Deterministic Capture
When a user pastes a multi-section spec or code, persist the original note immediately, split deterministically without AI calls, and stage candidate cards with Approve or Decline buttons.

## Phase B Relatedness & Hand-Off
After a candidate card is approved, compute its relatedness score against the active focus card, pass it to the Zone AI Brain, and propose Mark Resolved if the blocker is answered.`;
  switchExocortexView('zone', { persist: false });
  const result = deterministicSplitNodes(sampleSpec, { roomOverride: 'Exocortex Self-Build' });
  return result;
}

function setViewMode(mode, shouldRender = true) {
  switchExocortexView(mode || 'split', { persist: shouldRender, render: shouldRender });
}

function toggleProToolsPanel() {
  const panel = document.getElementById('pro_tools_panel');
  if (!panel) return;
  panel.style.display = (panel.style.display === 'none' || panel.style.display === '') ? 'flex' : 'none';
}

function showProjectScanBanner(message, showBuiltInPennyBtn = false) {
  const banner = document.getElementById('project_scan_banner');
  const txt = document.getElementById('project_scan_banner_text');
  const pennyBtn = document.getElementById('btn_load_builtin_penny');
  if (txt) txt.innerHTML = message;
  if (pennyBtn) pennyBtn.style.display = showBuiltInPennyBtn ? 'inline-block' : 'none';
  if (banner) banner.style.display = 'flex';
}

function dismissProjectScanBanner() {
  const banner = document.getElementById('project_scan_banner');
  if (banner) banner.style.display = 'none';
}

function toggleDeviceId() {
  state.device_id = state.device_id === 'pc' ? 'mobile' : 'pc';
  localStorage.setItem('exocortex_device_id', state.device_id);
  updateDeviceIdUI();
}

function updateDeviceIdUI() {
  const btn = document.getElementById('btn_device_id');
  if (btn) btn.textContent = state.device_id === 'mobile' ? '📱 Device: Mobile' : '💻 Device: PC';
}

// V3.2.9 Custom Projects Registry & Dual-Runtime File Importer
let pendingNewProjectFiles = [];

function getCustomProjects() {
  try {
    const list = JSON.parse(localStorage.getItem('penny_custom_projects') || '[]');
    return Array.isArray(list) ? list : [];
  } catch (_) {
    return [];
  }
}

function saveCustomProjects(list) {
  try {
    localStorage.setItem('penny_custom_projects', JSON.stringify(list || []));
  } catch (_) {}
}

const BUILTIN_EXOCORTEX_PROJECTS = [
  { id: 'Auto_Pitcher', name: 'Auto Pitcher (Your Bot)', label: 'Auto Pitcher (Your Bot)', builtIn: true, mode: 'builtin' },
  { id: 'Penny_Self_Target', name: 'Penny Project (Safe Clone :3001)', label: 'Penny Project (Safe Clone :3001)', builtIn: true, mode: 'builtin' },
  { id: 'Sandbox_Compare_A', name: 'Compare Project A', label: 'Compare Project A', builtIn: true, mode: 'builtin' },
  { id: 'Sandbox_Compare_B', name: 'Compare Project B', label: 'Compare Project B', builtIn: true, mode: 'builtin' }
];

function syncProjectsRegistry() {
  const deletedSet = new Set(Array.isArray(state.deleted_project_ids) ? state.deleted_project_ids : []);
  const nextProjects = { ...(state.projects || {}) };

  BUILTIN_EXOCORTEX_PROJECTS.forEach(p => {
    if (!deletedSet.has(p.id) && !nextProjects[p.id]) {
      nextProjects[p.id] = { ...p };
    }
  });

  const customs = getCustomProjects();
  customs.forEach(c => {
    if (c && c.id && !deletedSet.has(c.id)) {
      nextProjects[c.id] = {
        id: c.id,
        name: c.name || c.id,
        label: `📁 ${c.name || c.id}`,
        builtIn: false,
        mode: c.mode || 'custom'
      };
    }
  });

  (state.nodes || []).forEach(n => {
    const pid = n && n.project_id;
    if (pid && !deletedSet.has(pid) && !nextProjects[pid]) {
      const clean = pid.replace(/^custom_/, '').replace(/_/g, ' ');
      nextProjects[pid] = {
        id: pid,
        name: clean,
        label: `📁 ${clean}`,
        builtIn: false,
        mode: 'discovered'
      };
    }
  });

  if (Object.keys(nextProjects).length === 0) {
    const fallback = BUILTIN_EXOCORTEX_PROJECTS[0];
    nextProjects[fallback.id] = { ...fallback };
    state.deleted_project_ids = (state.deleted_project_ids || []).filter(id => id !== fallback.id);
  }

  state.projects = nextProjects;
  return state.projects;
}

function populateProjectSwitcherDropdown() {
  if (isConsoleBridgeEnabled() && state.console_state && state.console_state.projects && Object.keys(state.console_state.projects).length) {
    const listed = window.ExocortexEngine.list_projects(state.console_state);
    const activePid = state.console_state.active_project_id || listed.active_project_id;
    if (activePid) {
      state.active_project_id = activePid;
      try { localStorage.setItem('exocortex_active_project', activePid); } catch (_) {}
    }
    const sel = typeof document !== 'undefined' ? document.getElementById('project_switcher') : null;
    if (sel) {
      const groups = [
        { key: 'active', label: '📁 Active Projects', items: [] },
        { key: 'reference', label: '📚 Reference', items: [] },
        { key: 'archive', label: '🗄️ Archive', items: [] },
        { key: 'benchmark', label: '🧪 Benchmarks', items: [] }
      ];
      const groupMap = new Map(groups.map(g => [g.key, g]));
      for (const p of (listed.projects || [])) {
        const cat = String(p.category || 'active').toLowerCase();
        const target = groupMap.get(cat) || groupMap.get('active');
        target.items.push(p);
      }
      const optionsHtml = [
        ...groups.filter(g => g.items.length).map(g =>
          `<optgroup label="${escapeHtml(g.label)}">` +
          g.items.map(p => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.title)} (${p.verified_count}/${p.total_topics})</option>`).join('') +
          `</optgroup>`
        ),
        `<option value="all">🌐 All Isolated Projects</option>`,
        `<option value="__NEW_PROJECT__">➕ + New Project...</option>`
      ].join('');
      sel.innerHTML = optionsHtml;
      sel.value = activePid || (listed.projects[0] ? listed.projects[0].id : 'all');
    }
    return;
  }

  const registry = syncProjectsRegistry();
  const entries = Object.values(registry);
  const validIds = new Set(entries.map(p => p.id));

  if (!validIds.has(state.active_project_id)) {
    state.active_project_id = entries[0] ? entries[0].id : 'Auto_Pitcher';
    try { localStorage.setItem('exocortex_active_project', state.active_project_id); } catch (_) {}
  }

  const sel = typeof document !== 'undefined' ? document.getElementById('project_switcher') : null;
  if (sel) {
    const builtInEntries = entries.filter(p => p.builtIn);
    const customEntries = entries.filter(p => !p.builtIn);
    const optionsHtml = [
      ...builtInEntries.map(p => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.label || p.name || p.id)}</option>`),
      ...customEntries.map(p => `<option value="${escapeHtml(p.id)}">📁 ${escapeHtml(p.name || p.id)}</option>`),
      `<option value="__NEW_PROJECT__">➕ + New Project...</option>`
    ].join('');
    sel.innerHTML = optionsHtml;
    sel.value = state.active_project_id;
  }

  const delBtn = typeof document !== 'undefined'
    ? (document.getElementById('btn_delete_custom_project') || document.getElementById('btn_delete_project'))
    : null;
  if (delBtn) {
    delBtn.style.display = 'inline-flex';
  }
}

function openNewProjectModal() {
  pendingNewProjectFiles = [];
  const nameEl = document.getElementById('new_proj_name');
  const ideaEl = document.getElementById('new_proj_idea');
  const prevEl = document.getElementById('new_proj_file_preview');
  const modal = document.getElementById('new_project_modal');
  if (nameEl) nameEl.value = '';
  if (ideaEl) ideaEl.value = '';
  if (prevEl) prevEl.textContent = 'Drop files/folder here or click Select above (0 files queued).';
  if (modal) modal.style.display = 'flex';
}

function closeNewProjectModal() {
  const modal = document.getElementById('new_project_modal');
  if (modal) modal.style.display = 'none';
}

function onDeleteProjectClick() {
  const pid = state.active_project_id;
  if (!pid) return;
  syncProjectsRegistry();
  const proj = (state.projects && state.projects[pid]) || null;
  const name = (proj && (proj.name || proj.label)) || pid;
  if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
    const ok = window.confirm(`Delete project '${name}' and its experiment state?`);
    if (!ok) return false;
  }
  return deleteProject(pid, { confirm: false });
}

async function deleteProject(projectId, opts = { confirm: false }) {
  const pid = String(projectId || '').trim();
  if (!pid) return false;
  syncProjectsRegistry();
  const proj = (state.projects && state.projects[pid]) || null;
  const displayName = (proj && (proj.name || proj.label)) || pid;

  if (opts && opts.confirm && typeof window !== 'undefined' && typeof window.confirm === 'function') {
    const ok = window.confirm(`Delete project '${displayName}' and its experiment state?`);
    if (!ok) return false;
  }

  // Track deletion so built-ins aren't immediately re-seeded unless last-project fallback triggers
  if (!Array.isArray(state.deleted_project_ids)) state.deleted_project_ids = [];
  if (!state.deleted_project_ids.includes(pid)) {
    state.deleted_project_ids.push(pid);
  }

  // Remove from state.projects & penny_custom_projects
  if (state.projects && state.projects[pid]) {
    delete state.projects[pid];
  }
  const customs = getCustomProjects();
  saveCustomProjects(customs.filter(c => c && c.id !== pid));

  // Scoped cleanup ONLY: filter nodes & staging_nodes for deleted projectId (preserve raw_immutable audit history & other projects)
  state.nodes = (state.nodes || []).filter(n => !n || n.project_id !== pid);
  state.staging_nodes = (state.staging_nodes || []).filter(n => !n || n.project_id !== pid);

  // Remove project-scoped mermaid spec
  if (state.project_mermaid_specs && Object.prototype.hasOwnProperty.call(state.project_mermaid_specs, pid)) {
    delete state.project_mermaid_specs[pid];
    try {
      localStorage.setItem('exocortex_project_mermaid_specs', JSON.stringify(state.project_mermaid_specs));
    } catch (_) {}
  }

  // Remove scoped localStorage key
  try { localStorage.removeItem(getProjectStorageKey(pid)); } catch (_) {}
  try { localStorage.removeItem(`${STORAGE_KEY}_${pid}`); } catch (_) {}

  // Safe fallback if active project was deleted (never leave workspace blank/broken)
  const remainingIds = Object.keys(state.projects || {});
  if (remainingIds.length === 0) {
    const fallback = BUILTIN_EXOCORTEX_PROJECTS[0];
    state.deleted_project_ids = state.deleted_project_ids.filter(id => id !== fallback.id);
    state.projects[fallback.id] = { ...fallback };
    remainingIds.push(fallback.id);
  }

  if (state.active_project_id === pid || !state.projects[state.active_project_id]) {
    const nextId = remainingIds[0] || 'Auto_Pitcher';
    state.active_project_id = nextId;
    try { localStorage.setItem('exocortex_active_project', nextId); } catch (_) {}
    state.active_focus = null;
    state.activeFocusNodeId = null;
    state.focusNodeId = null;
    state.zone_pinned_id = null;
    state.zone_temp_focus_id = null;
    state.temp_focus_id = null;
    state.skipped_node_ids = [];
    state.selected_focus_ids = [];
    try {
      localStorage.removeItem('exocortex_zone_pinned_id');
      localStorage.removeItem('exocortex_zone_temp_focus_id');
    } catch (_) {}
    if (state.focus_context_state) {
      state.focus_context_state.active_focus_id = null;
      state.focus_context_state.active_room_id = 'ALL';
      state.focus_context_state.why_here_reason = 'Switched after deleting project. Pick a card or send a note in Zone.';
    }
  }

  populateProjectSwitcherDropdown();
  await syncState({ replaceProject: true });
  if (typeof renderAll === 'function') renderAll();
  return true;
}

async function deleteActiveCustomProject() {
  return onDeleteProjectClick();
}

function filterAllowedImportFiles(fileList) {
  const allowedExt = /\.(js|ts|jsx|tsx|py|gs|html|css|json|md|txt)$/i;
  const ignoredDir = /(^|[\/\\])(node_modules|\.git|dist|build|\.next|__pycache__|coverage)([\/\\]|$)/i;
  return Array.from(fileList || []).filter(f => {
    const rel = f.webkitRelativePath || f.name || '';
    if (ignoredDir.test(rel)) return false;
    return allowedExt.test(f.name || '');
  });
}

function renderNewProjectFilePreview() {
  const prevEl = document.getElementById('new_proj_file_preview');
  if (!prevEl) return;
  if (!pendingNewProjectFiles.length) {
    prevEl.textContent = 'No supported source/spec files found (0 files queued).';
    return;
  }
  const sample = pendingNewProjectFiles.slice(0, 18).map(f => `• ${escapeHtml(f.webkitRelativePath || f.name)}`).join('<br/>');
  const extra = pendingNewProjectFiles.length > 18 ? `<br/><em>+ ${pendingNewProjectFiles.length - 18} more file(s)...</em>` : '';
  prevEl.innerHTML = `<strong>${pendingNewProjectFiles.length} file(s) ready to import:</strong><br/>${sample}${extra}`;
}

function onNewProjectFilesSelected(event) {
  const files = filterAllowedImportFiles(event.target && event.target.files);
  if (files.length) {
    pendingNewProjectFiles = files;
    const nameEl = document.getElementById('new_proj_name');
    if (nameEl && !nameEl.value.trim()) {
      const firstRel = files[0].webkitRelativePath || '';
      const folderName = firstRel.includes('/') ? firstRel.split('/')[0] : files[0].name.replace(/\.[^.]+$/, '');
      if (folderName) nameEl.value = folderName;
    }
  }
  renderNewProjectFilePreview();
}

function onNewProjectDrop(event) {
  event.preventDefault();
  const files = filterAllowedImportFiles(event.dataTransfer && event.dataTransfer.files);
  if (files.length) {
    pendingNewProjectFiles = files;
  }
  renderNewProjectFilePreview();
}

function registerCustomProject(rawName, mode) {
  const cleanName = String(rawName || '').trim() || `Project_${Date.now().toString().slice(-4)}`;
  const slug = 'Proj_' + cleanName.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 32) + '_' + Math.random().toString(36).substring(2, 6);
  const customs = getCustomProjects();
  customs.push({ id: slug, name: cleanName, mode, created_at: Date.now() });
  saveCustomProjects(customs);
  if (!state.projects) state.projects = {};
  state.projects[slug] = { id: slug, name: cleanName, label: `📁 ${cleanName}`, builtIn: false, mode: mode || 'custom' };
  if (Array.isArray(state.deleted_project_ids)) {
    state.deleted_project_ids = state.deleted_project_ids.filter(id => id !== slug);
  }
  return { id: slug, name: cleanName };
}

async function createNewProjectFromIdea() {
  const nameEl = document.getElementById('new_proj_name');
  const ideaEl = document.getElementById('new_proj_idea');
  const rawName = (nameEl && nameEl.value.trim()) || '';
  const rawIdea = (ideaEl && ideaEl.value.trim()) || '';
  if (!rawName) {
    alert('Please enter a Project Name first.');
    return;
  }
  if (isConsoleBridgeEnabled() && state.console_state) {
    const reason = rawIdea || `Project "${rawName}" created in Visual App.`;
    let createdOk = false;
    if (state.server_online && !(typeof isHostedOnFirebase === 'function' && isHostedOnFirebase())) {
      try {
        const res = await consoleServerFetch('/api/console/controller', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'create_project', title: rawName, reason, description: rawIdea || reason })
        });
        const data = await res.json().catch(() => null);
        if (res.ok && data && data.state) {
          saveLocalConsoleStateBridge(data.state);
          createdOk = true;
        }
      } catch (_) {}
    }
    if (!createdOk) {
      const res = window.ExocortexEngine.create_project(state.console_state, { title: rawName, reason, description: rawIdea || reason });
      if (res && res.ok) {
        saveLocalConsoleStateBridge(state.console_state);
        createdOk = true;
      }
    }
    if (createdOk && rawIdea) {
      if (state.server_online && !(typeof isHostedOnFirebase === 'function' && isHostedOnFirebase())) {
        const ing = await consoleServerFetch('/api/console/ingest', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ files: [{ name: `${rawName}.md`, content: rawIdea }], projectTitle: '', device_id: state.device_id || 'pc' })
        }).then(r => r.json()).catch(() => null);
        if (ing && ing.state) saveLocalConsoleStateBridge(ing.state);
      } else {
        window.ExocortexEngine.ingestDocuments(state.console_state, [{ name: `${rawName}.md`, content: rawIdea }], { device_id: state.device_id || 'pc' });
        saveLocalConsoleStateBridge(state.console_state);
      }
    }
    if (createdOk) {
      closeNewProjectModal();
      projectConsoleStateToVisualNodes(state.console_state);
      populateProjectSwitcherDropdown();
      await syncState();
      renderAll();
      return;
    }
  }
  const proj = registerCustomProject(rawName, 'idea');
  const storyItems = rawIdea ? splitStoryIntoRuleItems(rawIdea) : [];

  if (storyItems.length >= 2) {
    detectStoryBatchContradictions(storyItems, []);
    state.active_project_id = proj.id;
    localStorage.setItem('exocortex_active_project', proj.id);
    populateProjectSwitcherDropdown();
    closeNewProjectModal();

    const anchorNode = persistRawAnchor(rawIdea, 'human_zone_input');
    const createdNodes = [];
    const stagedIdByStoryId = new Map();
    storyItems.forEach((item, idx) => {
      const nid = `rule-${Date.now().toString(36)}-${idx + 1}-${Math.random().toString(36).substring(2, 6)}`;
      stagedIdByStoryId.set(item.id, nid);
    });

    storyItems.forEach((item, idx) => {
      const nid = stagedIdByStoryId.get(item.id);
      const isConflict = item.kind === 'conflict' && Boolean(item.conflict_reason);
      const conflictTargets = (item.contradicts_ids || []).map(sid => stagedIdByStoryId.get(sid) || sid).filter(Boolean);
      const node = {
        id: nid,
        node_id: nid,
        project_id: proj.id,
        node_type: isConflict ? 'frustration' : 'task',
        raw_parent_id: anchorNode ? anchorNode.id : null,
        type: isConflict ? 'claim' : 'task',
        room_cluster: item.room_cluster || 'Story Rules',
        question: isConflict
          ? `⚠️ Contradiction detected on "${item.title}": ${item.conflict_reason} Which rule should win?`
          : (item.question || ''),
        ai_explanation: item.raw_text,
        human_notes: isConflict ? `⚠️ CONTRADICTION: ${item.conflict_reason}` : `• ${item.raw_text}`,
        projected_issues: isConflict ? [item.conflict_reason] : [],
        conflict_reason: item.conflict_reason || null,
        contradicts_ids: conflictTargets,
        story_kind: item.kind,
        human_layer: {
          summary: item.title,
          raw_notes: item.raw_text,
          spatial_pos: { x: 120 + idx * 290, y: 140 + (isConflict ? 40 : 0), z: 0 },
          manual_override_lock: false
        },
        ai_layer: {
          room_cluster: item.room_cluster || 'Story Rules',
          source_pointer: `StoryPaste:line-${idx + 1}`,
          code_snippet: '',
          status: isConflict ? 'spec_conflict' : 'healthy',
          foreground_urgency: isConflict ? 3 : 2,
          helper_notes: item.conflict_reason || item.raw_text,
          edges: conflictTargets,
          connector_alert: isConflict ? `⚠️ Contradiction: ${item.conflict_reason}` : null
        }
      };
      ensureV32NodeFields(node);
      if (isConflict) {
        node.verify_emotion.status = 'NEEDS_HUMAN';
        node.verify_emotion.urgency_score = 9;
        node.urgency = 9;
        node.aiUrgencyScore = 9;
        node.ai_reasoning.last_thought = item.conflict_reason;
        node.ai_reasoning.planned_actions = ['UPDATE_NODE', 'MARK_RESOLVED'];
      }
      state.nodes.push(node);
      createdNodes.push(node);
    });

    if (typeof reframeWholeGraphFromRawImmutable === 'function') {
      reframeWholeGraphFromRawImmutable({ projectId: proj.id, re_split: false, skipRender: true }, state);
    }
    syncState();
    if (createdNodes[0]) selectFocus(createdNodes[0].id, { reason: createdNodes[0].conflict_reason || 'Split story rules on project creation' });
    else renderAll();
    return;
  }

  const rootId = 'node-root-' + Math.random().toString(36).substring(2, 9);
  const goalText = rawIdea || `Initial project goal for ${proj.name}`;
  const rootNode = {
    id: rootId,
    node_id: rootId,
    project_id: proj.id,
    node_type: 'raw_anchor',
    raw_parent_id: null,
    type: 'note',
    room_cluster: 'Project Architecture',
    question: '',
    ai_explanation: goalText,
    human_notes: `🎯 Project Goal: ${goalText}`,
    human_layer: {
      summary: synthesizeIdeaTitle(proj.name),
      raw_notes: goalText,
      spatial_pos: { x: 340, y: 260, z: 0 },
      manual_override_lock: false
    },
    ai_layer: {
      room_cluster: 'Project Architecture',
      source_pointer: 'Project Root Idea',
      code_snippet: '',
      status: 'healthy',
      foreground_urgency: 2,
      helper_notes: goalText,
      edges: []
    }
  };
  ensureV32NodeFields(rootNode);
  rootNode.cognitive.human_intent_notes = [`🎯 Project Goal: ${goalText}`];
  state.nodes.push(rootNode);
  state.active_project_id = proj.id;
  localStorage.setItem('exocortex_active_project', proj.id);
  populateProjectSwitcherDropdown();
  closeNewProjectModal();
  syncState();
  selectFocus(rootId);
}

function readFileAsTextClient(file) {
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => resolve('');
    reader.readAsText(file);
  });
}

function parseImportedFileIntoNodes(file, text, projectId, indexOffset = 0) {
  const relPath = file.webkitRelativePath || file.name || `file_${indexOffset}`;
  const ext = (relPath.match(/\.([^.]+)$/) || [])[1]?.toLowerCase() || '';
  const baseModule = relPath.split(/[\/\\]/).slice(-2).join('/') || file.name;
  const roomName = baseModule.replace(/\.[^.]+$/, '') || 'Imported Module';
  const created = [];

  if (['js', 'ts', 'jsx', 'tsx', 'gs', 'py'].includes(ext)) {
    const lines = String(text || '').split(/\r?\n/);
    const fnRegex = ext === 'py'
      ? /^\s*(?:async\s+)?def\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*\(([^)]*)\)/
      : /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+([a-zA-Z0-9_$]+)\s*\(([^)]*)\)|^\s*(?:export\s+)?const\s+([a-zA-Z0-9_$]+)\s*=\s*(?:async\s*)?\(([^)]*)\)\s*=>/;

    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(fnRegex);
      if (!m) continue;
      const fnName = m[1] || m[3];
      const fnArgs = m[2] || m[4] || '';
      const snippet = lines.slice(i, Math.min(lines.length, i + 45)).join('\n');
      const nodeId = `${projectId}--fn-${fnName}-${i}`;
      const node = {
        id: nodeId,
        node_id: nodeId,
        project_id: projectId,
        node_type: 'code_unit',
        is_read_only_source: true,
        raw_parent_id: null,
        type: 'function',
        room_cluster: roomName,
        question: '',
        ai_explanation: `Imported function ${fnName}(${fnArgs}) from ${relPath}:${i + 1}.`,
        human_notes: '',
        human_layer: {
          summary: fnName,
          raw_notes: `Imported from ${relPath}:${i + 1}`,
          spatial_pos: { x: 240 + ((created.length + indexOffset) % 5) * 250, y: 180 + Math.floor((created.length + indexOffset) / 5) * 190, z: 0 },
          manual_override_lock: false
        },
        ai_layer: {
          room_cluster: roomName,
          source_pointer: `${relPath}:${i + 1}`,
          code_snippet: snippet,
          status: 'healthy',
          foreground_urgency: 1,
          helper_notes: `Read-only imported function from ${relPath}`,
          edges: []
        }
      };
      ensureV32NodeFields(node);
      created.push(node);
      if (created.length >= 25) break;
    }
  }

  if (created.length === 0) {
    const isSpec = ['md', 'txt'].includes(ext);
    const fullText = String(text || '').trim();
    if (isSpec && fullText.length > 450 && typeof splitStructuredSpecIntoUnits === 'function') {
      const units = splitStructuredSpecIntoUnits(fullText).slice(0, 120);
      let prevId = null;
      units.forEach((u, idx) => {
        const nodeId = `${projectId}--sec-${idx}-${Math.random().toString(36).substring(2, 6)}`;
        const node = {
          id: nodeId,
          node_id: nodeId,
          project_id: projectId,
          node_type: 'note',
          is_read_only_source: false,
          raw_parent_id: prevId,
          type: 'note',
          room_cluster: u.room_cluster || 'Specs & Notes',
          question: u.question || '',
          ai_explanation: u.body,
          human_notes: u.body,
          human_layer: {
            summary: u.title,
            raw_notes: u.body,
            spatial_pos: { x: 260 + (idx % 5) * 250, y: 200 + Math.floor(idx / 5) * 190, z: 0 },
            manual_override_lock: false
          },
          ai_layer: {
            room_cluster: u.room_cluster || 'Specs & Notes',
            source_pointer: `${relPath}:${u.startOffset}-${u.endOffset}`,
            code_snippet: '',
            status: 'healthy',
            foreground_urgency: 1,
            helper_notes: `Imported section from ${relPath}`,
            edges: prevId ? [prevId] : []
          },
          docMemoryRef: {
            docId: relPath,
            sectionId: `sec-${relPath}-${u.startOffset}-${u.endOffset}`.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
            sectionTitle: `${u.room_cluster} · ${u.title}`,
            startOffset: u.startOffset,
            endOffset: u.endOffset,
            pointerLabel: `📄 ${file.name} §${u.startOffset}-${u.endOffset}`
          }
        };
        if (prevId && created[created.length - 1]) {
          created[created.length - 1].ai_layer.edges.push(nodeId);
        }
        ensureV32NodeFields(node);
        created.push(node);
        prevId = nodeId;
      });
    } else {
      const nodeId = `${projectId}--file-${Math.random().toString(36).substring(2, 9)}`;
      const preview = fullText.slice(0, 1800);
      const node = {
        id: nodeId,
        node_id: nodeId,
        project_id: projectId,
        node_type: isSpec ? 'note' : 'code_unit',
        is_read_only_source: true,
        raw_parent_id: null,
        type: isSpec ? 'note' : 'function',
        room_cluster: isSpec ? 'Specs & Notes' : roomName,
        question: '',
        ai_explanation: isSpec ? preview.slice(0, 320) : `Imported file ${relPath} (${linesCount(text)} lines).`,
        human_notes: isSpec ? preview.slice(0, 600) : '',
        human_layer: {
          summary: file.name,
          raw_notes: preview.slice(0, 400) || `Imported ${relPath}`,
          spatial_pos: { x: 260 + (indexOffset % 5) * 250, y: 200 + Math.floor(indexOffset / 5) * 190, z: 0 },
          manual_override_lock: false
        },
        ai_layer: {
          room_cluster: isSpec ? 'Specs & Notes' : roomName,
          source_pointer: relPath,
          code_snippet: isSpec ? '' : preview,
          status: 'healthy',
          foreground_urgency: 1,
          helper_notes: `Imported from ${relPath}`,
          edges: []
        }
      };
      ensureV32NodeFields(node);
      created.push(node);
    }
  }
  return created;
}

function linesCount(s) {
  return String(s || '').split(/\r?\n/).length;
}

async function createNewProjectFromFiles() {
  const nameEl = document.getElementById('new_proj_name');
  const rawName = (nameEl && nameEl.value.trim()) || '';
  if (!rawName) {
    alert('Please enter a Project Name first.');
    return;
  }
  if (!pendingNewProjectFiles.length) {
    alert('Please select or drop at least 1 file or folder to import.');
    return;
  }
  if (isConsoleBridgeEnabled() && state.console_state) {
    const filesToRead = pendingNewProjectFiles.slice(0, 40);
    const loadedFiles = [];
    for (let i = 0; i < filesToRead.length; i++) {
      const f = filesToRead[i];
      const txt = await readFileAsTextClient(f);
      if (txt && txt.trim()) {
        loadedFiles.push({ name: f.name, relativePath: f.webkitRelativePath || f.name, content: txt });
      }
    }
    if (loadedFiles.length) {
      let switched = false;
      if (state.server_online && !(typeof isHostedOnFirebase === 'function' && isHostedOnFirebase())) {
        const cr = await consoleServerFetch('/api/console/controller', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'create_project', title: rawName, reason: `Imported ${loadedFiles.length} file(s) via Visual App.` })
        }).then(r => r.json()).catch(() => null);
        if (cr && cr.ok && cr.state) {
          saveLocalConsoleStateBridge(cr.state);
          switched = true;
          const ing = await consoleServerFetch('/api/console/ingest', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ files: loadedFiles, projectTitle: '', device_id: state.device_id || 'pc' })
          }).then(r => r.json()).catch(() => null);
          if (ing && ing.ok && ing.state) saveLocalConsoleStateBridge(ing.state);
        }
      }
      if (!switched) {
        const cr = window.ExocortexEngine.create_project(state.console_state, { title: rawName, reason: `Imported ${loadedFiles.length} file(s) via Visual App.` });
        if (cr && cr.ok) {
          window.ExocortexEngine.ingestDocuments(state.console_state, loadedFiles, { device_id: state.device_id || 'pc' });
          saveLocalConsoleStateBridge(state.console_state);
          switched = true;
        }
      }
      if (switched) {
        closeNewProjectModal();
        projectConsoleStateToVisualNodes(state.console_state);
        populateProjectSwitcherDropdown();
        await syncState();
        renderAll();
        return;
      }
    }
  }
  const proj = registerCustomProject(rawName, 'import');
  const allCreated = [];
  const filesToRead = pendingNewProjectFiles.slice(0, 60);
  for (let i = 0; i < filesToRead.length; i++) {
    const f = filesToRead[i];
    const txt = await readFileAsTextClient(f);
    const nodes = parseImportedFileIntoNodes(f, txt, proj.id, allCreated.length);
    allCreated.push(...nodes);
  }
  allCreated.forEach(a => {
    const code = a.ai_layer?.code_snippet || '';
    if (!code) return;
    allCreated.forEach(b => {
      if (a.id === b.id) return;
      const bName = b.human_layer?.summary || '';
      if (bName.length >= 4 && code.includes(bName)) {
        a.ai_layer.edges = Array.from(new Set([...(a.ai_layer.edges || []), b.id]));
      }
    });
  });

  state.nodes.push(...allCreated);
  state.active_project_id = proj.id;
  localStorage.setItem('exocortex_active_project', proj.id);
  populateProjectSwitcherDropdown();
  closeNewProjectModal();
  autoOrganizeCanvasLayout();
  if (typeof reframeWholeGraphFromRawImmutable === 'function') {
    reframeWholeGraphFromRawImmutable({ projectId: proj.id, re_split: false, skipRender: true }, state);
  }
  syncState();
  if (allCreated[0]) {
    selectFocus(allCreated[0].id);
  } else {
    renderAll();
  }
  showProjectScanBanner(`✅ Created & imported <strong>${escapeHtml(proj.name)}</strong> (${allCreated.length} cards across ${filesToRead.length} file(s)).`, false);
}

async function switchProject(projectId) {
  if (projectId === '__NEW_PROJECT__') {
    const sel = document.getElementById('project_switcher');
    if (sel) sel.value = state.active_project_id;
    openNewProjectModal();
    return;
  }
  if (isConsoleBridgeEnabled() && state.console_state) {
    const targetPid = String(projectId || 'all').trim() || 'all';
    if (state.server_online && !(typeof isHostedOnFirebase === 'function' && isHostedOnFirebase())) {
      try {
        const res = await consoleServerFetch('/api/console/controller', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'switch_project', project_id: targetPid })
        });
        const data = await res.json().catch(() => null);
        if (res.ok && data && data.state) {
          saveLocalConsoleStateBridge(data.state);
        }
      } catch (_) {}
    } else {
      window.ExocortexEngine.switch_project(state.console_state, targetPid);
      saveLocalConsoleStateBridge(state.console_state);
    }
    state.active_project_id = state.console_state.active_project_id || targetPid;
    localStorage.setItem('exocortex_active_project', state.active_project_id);
    projectConsoleStateToVisualNodes(state.console_state);
    populateProjectSwitcherDropdown();
    stepWebAiLayout('initial_load', { skipSync: true, skipRender: true });
    renderAll();
    if (typeof pushCloudStateToFirebase === 'function') pushCloudStateToFirebase();
    return;
  }
  state.active_project_id = projectId || 'Auto_Pitcher';
  localStorage.setItem('exocortex_active_project', state.active_project_id);
  if (typeof populateProjectSwitcherDropdown === 'function') populateProjectSwitcherDropdown();
  state.zone_room_filter = 'ALL';
  dismissProjectScanBanner();
  await loadNodes();
  ensureAllNodesV32();
  state.active_focus = null;
  state.activeFocusNodeId = null;
  state.focusNodeId = null;
  state.zone_pinned_id = null;
  state.zone_temp_focus_id = null;
  state.temp_focus_id = null;
  state.skipped_node_ids = [];
  if (state.what_if_bridge_active) runWhatIfBridgeScan();
  stepWebAiLayout('initial_load', { skipSync: true, skipRender: true });
  renderAll();
  if (typeof pushCloudStateToFirebase === 'function') pushCloudStateToFirebase();
}

function getGeminiEndpoint(tier = 'fast') {
  const rawModel = tier === 'strong' ? (state.model_strong || 'gemini-2.5-pro') : (state.model_fast || 'gemini-flash-latest');
  const modelId = rawModel.replace(/^models\//, '');
  return `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent`;
}

function populateModelSelectors() {
  const list = (state.available_models && state.available_models.length) ? state.available_models : FALLBACK_MODELS;
  const fastSel = document.getElementById('gemini_model_fast');
  const strongSel = document.getElementById('gemini_model_strong');
  const optsHtml = list.map(m => `<option value="${escapeHtml(m.id)}">${escapeHtml(m.displayName || m.id)} (${escapeHtml(m.id)})</option>`).join('');
  if (fastSel) {
    fastSel.innerHTML = optsHtml;
    if (!list.some(m => m.id === state.model_fast)) state.model_fast = list[0].id;
    fastSel.value = state.model_fast;
  }
  if (strongSel) {
    strongSel.innerHTML = optsHtml;
    if (!list.some(m => m.id === state.model_strong)) {
      const pro = list.find(m => /pro|ultra|hydrogen/i.test(m.id));
      state.model_strong = pro ? pro.id : list[0].id;
    }
    strongSel.value = state.model_strong;
  }
  const st = document.getElementById('gemini_models_status');
  if (st) st.textContent = `${list.length} generateContent model(s) ready`;
}

function saveSelectedModels() {
  const fastSel = document.getElementById('gemini_model_fast');
  const strongSel = document.getElementById('gemini_model_strong');
  if (fastSel && fastSel.value) {
    state.model_fast = fastSel.value;
    localStorage.setItem('exocortex_model_fast', state.model_fast);
  }
  if (strongSel && strongSel.value) {
    state.model_strong = strongSel.value;
    localStorage.setItem('exocortex_model_strong', state.model_strong);
  }
}

async function fetchAvailableGeminiModels(notifyOnMissingKey = false) {
  const apiKey = getEffectiveGeminiKey();
  const st = document.getElementById('gemini_models_status');
  if (!apiKey) {
    if (notifyOnMissingKey) alert('Save a Gemini API Key first to fetch live models.');
    populateModelSelectors();
    return FALLBACK_MODELS;
  }
  if (st) st.textContent = '⏳ Fetching available models...';
  try {
    const collected = [];
    let pageToken = '';
    for (let page = 0; page < 5; page++) {
      const qs = pageToken ? `?pageSize=100&pageToken=${encodeURIComponent(pageToken)}` : '?pageSize=100';
      const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models${qs}`, {
        method: 'GET',
        headers: { 'X-goog-api-key': apiKey }
      });
      if (!resp.ok) {
        const errText = await resp.text();
        showGeminiError(resp.status, errText.slice(0, 120));
        throw new Error(`HTTP ${resp.status}`);
      }
      const data = await resp.json();
      const models = Array.isArray(data.models) ? data.models : [];
      models.forEach(m => {
        const methods = m.supportedGenerationMethods || [];
        if (methods.includes('generateContent')) {
          collected.push({
            id: String(m.name || '').replace(/^models\//, ''),
            displayName: m.displayName || String(m.name || '').replace(/^models\//, ''),
            inputTokenLimit: m.inputTokenLimit || 0
          });
        }
      });
      if (!data.nextPageToken) break;
      pageToken = data.nextPageToken;
    }
    if (collected.length > 0) {
      state.available_models = collected;
      localStorage.setItem('exocortex_available_models', JSON.stringify(collected));
      populateModelSelectors();
      if (st) st.textContent = `✅ ${collected.length} live Gemini models loaded`;
      return collected;
    }
    populateModelSelectors();
    return FALLBACK_MODELS;
  } catch (err) {
    console.warn('[fetchAvailableGeminiModels]', err.message);
    if (st) st.textContent = `⚠️ Using fallback list (${err.message})`;
    populateModelSelectors();
    return FALLBACK_MODELS;
  }
}

// Gemini Key Management Functions
function toggleApiKeyPanel() {
  const panel = document.getElementById('api_key_panel');
  if (!panel) return;
  if (panel.style.display === 'none' || panel.style.display === '') {
    panel.style.display = 'flex';
    const stored = getEffectiveGeminiKey();
    document.getElementById('gemini_api_key_input').value = stored;
    populateModelSelectors();
  } else {
    panel.style.display = 'none';
  }
}

function showGeminiError(status, message) {
  const banner = document.getElementById('gemini_error_banner');
  const text = document.getElementById('gemini_error_text');
  if (banner && text) {
    text.textContent = `🔴 Gemini API Error [HTTP ${status}]: ${message} — falling back to offline mode`;
    banner.style.display = 'flex';
  }
}

function dismissGeminiError() {
  const banner = document.getElementById('gemini_error_banner');
  if (banner) banner.style.display = 'none';
}

function saveGeminiApiKey() {
  const val = document.getElementById('gemini_api_key_input').value.trim();
  dismissGeminiError();

  if (val) {
    localStorage.setItem('exocortex_gemini_key', val);
    console.log('[Gemini Key] Saved key to localStorage.');
    if (typeof pushCloudSettingsToFirebase === 'function') pushCloudSettingsToFirebase({ gemini_api_key: val }).catch(() => {});
    fetchAvailableGeminiModels(false);
  } else {
    localStorage.removeItem('exocortex_gemini_key');
  }
  updateGeminiKeyStatusUI(Boolean(val));
  if (typeof updateZoneAiStatusPill === 'function') updateZoneAiStatusPill(Boolean(val));
  // Hide panel on success
  document.getElementById('api_key_panel').style.display = 'none';
}

function clearGeminiApiKey() {
  localStorage.removeItem('exocortex_gemini_key');
  const inp = document.getElementById('gemini_api_key_input');
  if (inp) inp.value = '';
  if (typeof pushCloudSettingsToFirebase === 'function') pushCloudSettingsToFirebase({ gemini_api_key: '' }).catch(() => {});
  dismissGeminiError();
  updateGeminiKeyStatusUI(false);
  if (typeof updateZoneAiStatusPill === 'function') updateZoneAiStatusPill(false);
  console.log('[Gemini Key] Cleared saved Gemini key.');
}

function updateGeminiKeyStatusUI(isActive = false) {
  const statusEl = document.getElementById('gemini_key_status');
  const stored = getEffectiveGeminiKey();
  if (statusEl) {
    if (!stored) {
      statusEl.innerHTML = '<span style="color: var(--warning); font-weight: bold;">● Heuristic Mode (No Key)</span>';
    } else if (isActive) {
      statusEl.innerHTML = '<span style="color: var(--success); font-weight: bold;">🟢 Gemini Live (Pre-loaded Key Active)</span>';
    } else {
      statusEl.innerHTML = '<span style="color: var(--success); font-weight: bold;">🟢 Gemini Ready (Pre-loaded Key)</span>';
    }
  }
}


// Web View is non-draggable by human; clicking a card sets focus & triggers AI spatial layout
function setupDragListeners() {
  state.drag = { active: false, nodeId: null, startX: 0, startY: 0, origX: 0, origY: 0, moved: false, hoverNodeId: null };
}

function onNodeDropped() {
  // Manual drag repositioning disabled; AI layout manages coordinates automatically
}

// AI Context Adaptation trigger (dynamic situation reasoning, zero canned templates)
function adaptNodeContext(node, neighbor) {
  const dynamicQuestion = (typeof synthesizeSituationQuestion === 'function')
    ? synthesizeSituationQuestion(node)
    : '';

  const fitText = neighbor
    ? `Re-aligned and grouped near neighbor node <code>${neighbor.human_layer.summary}</code> inside room <i>"${node.ai_layer.room_cluster}"</i>.`
    : `Assigned to room <i>"${node.ai_layer.room_cluster}"</i>.`;

  node.ai_layer.helper_notes = `
<strong>💡 Core Concept:</strong> [Type: ${node.type.toUpperCase()}] ${node.human_layer.summary} — human-repositioned modular concept.<br/><br/>
<strong>🏛️ Architectural Fit:</strong> ${fitText}${dynamicQuestion ? `<br/><br/><strong>❓ Situation Reasoning:</strong> ${escapeHtml(dynamicQuestion)}` : ''}
  `.trim();
}

// Problem Connector Evaluator (project-scoped, plain English, bidirectional)
function evaluateProblemConnectors() {
  const projNodes = getProjectNodes();
  projNodes.forEach(node => {
    const outEdges = Array.isArray(node.ai_layer?.edges) ? node.ai_layer.edges : [];
    const hasOut = outEdges.length > 0 || (Array.isArray(node.topology?.outputs_to) && node.topology.outputs_to.length > 0);
    const hasIn = (Array.isArray(node.topology?.inputs_from) && node.topology.inputs_from.length > 0) ||
      projNodes.some(p => p.id !== node.id && Array.isArray(p.ai_layer?.edges) && p.ai_layer.edges.includes(node.id));
    if (projNodes.length > 1 && !hasOut && !hasIn && node.id !== 'node-a-uuid' && node.node_type !== 'raw_anchor') {
      node.ai_layer.connector_alert = "Not connected to any other step yet";
    } else {
      let mismatchFound = false;
      const myRooms = new Set((node.room_memberships || []).map(m => m.room_id).filter(Boolean));
      const feedTargets = new Set(((node.logic_contract?.link_edges) || []).map(e => e.to_id).filter(Boolean));
      const pBridgeTargets = new Set((node.p_bridges || []).map(b => b.target_node_id).filter(Boolean));
      for (const relId of outEdges) {
        const other = projNodes.find(n => n.id === relId);
        if (other && node.ai_layer.room_cluster !== other.ai_layer.room_cluster) {
          const otherRooms = new Set((other.room_memberships || []).map(m => m.room_id).filter(Boolean));
          const sharesVennRoom = Array.from(myRooms).some(rid => otherRooms.has(rid));
          const isValidCrossLink =
            node.human_layer?.human_verified_edges?.includes(other.id) ||
            sharesVennRoom ||
            feedTargets.has(other.id) ||
            pBridgeTargets.has(other.id);
          if (!isValidCrossLink) {
            mismatchFound = true;
            break;
          }
        }
      }
      node.ai_layer.connector_alert = mismatchFound ? "Connected across rooms" : null;
    }
  });

  const count = projNodes.filter(n => n.ai_layer.connector_alert).length;
  const filterBtn = document.getElementById('btn_problem_filter');
  if (filterBtn) {
    if (count > 0) {
      filterBtn.textContent = `🔗 Unlinked Cards (${count})`;
      filterBtn.style.display = 'inline-block';
    } else {
      filterBtn.style.display = 'none';
    }
  }
}

function toggleProblemConnectorFilter() {
  state.problem_filter_active = !state.problem_filter_active;
  const filterBtn = document.getElementById('btn_problem_filter');
  if (filterBtn) {
    if (state.problem_filter_active) {
      filterBtn.style.backgroundColor = '#DC2626';
      filterBtn.style.color = '#fff';
    } else {
      filterBtn.style.backgroundColor = 'transparent';
      filterBtn.style.color = 'var(--danger)';
    }
  }
  renderAll();
}


// Persistent Constant Zone Scratchpad (no auto-wipe on typing pause or blur)
function setupListeners() {
  const txt = document.getElementById('raw_input');
  if (txt) {
    txt.value = localStorage.getItem('exocortex_zone_scratchpad') || '';
    txt.addEventListener('input', () => {
      localStorage.setItem('exocortex_zone_scratchpad', txt.value);
    });
    txt.addEventListener('paste', handleClipboardPaste);
  }
  const chatIn = document.getElementById('zone_chat_input');
  if (chatIn) {
    chatIn.addEventListener('paste', handleClipboardPaste);
  }
}

function handleClipboardPaste(e) {
  const items = (e.clipboardData && e.clipboardData.items) ? Array.from(e.clipboardData.items) : [];
  const imageItems = items.filter(it => it.type && it.type.startsWith('image/'));
  if (!imageItems.length) return;
  e.preventDefault();
  imageItems.forEach((it, idx) => {
    const file = it.getAsFile();
    if (file) addImageAttachmentFromFile(file, file.name || `screenshot-${Date.now()}-${idx + 1}.png`);
  });
}

function compressDataUrl(rawDataUrl, maxW = 900, quality = 0.75) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const scale = img.width > maxW ? (maxW / img.width) : 1;
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * scale));
        c.height = Math.max(1, Math.round(img.height * scale));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        resolve({ dataUrl: c.toDataURL('image/jpeg', quality), mime: 'image/jpeg' });
      } catch (_) {
        resolve({ dataUrl: rawDataUrl, mime: 'image/png' });
      }
    };
    img.onerror = () => resolve({ dataUrl: rawDataUrl, mime: 'image/png' });
    img.src = rawDataUrl;
  });
}
function addImageAttachmentFromFile(file, label) {
  const reader = new FileReader();
  reader.onload = async () => {
    const rawDataUrl = String(reader.result || '');
    const pushCompressed = (finalDataUrl, mimeType) => {
      const comma = finalDataUrl.indexOf(',');
      const base64 = comma > -1 ? finalDataUrl.slice(comma + 1) : '';
      state.pending_attachments.push({
        id: 'att-' + Math.random().toString(36).substring(2, 9),
        name: label || file.name || 'image.jpg',
        kind: 'image',
        mimeType,
        base64,
        dataUrl: finalDataUrl
      });
      renderPendingAttachments();
    };
    try {
      const { dataUrl, mime } = await compressDataUrl(rawDataUrl, 900, 0.75);
      pushCompressed(dataUrl, mime, label);
    } catch (e) {
      // fallback: use raw dataUrl if compression fails (e.g., unsupported format)
      pushCompressed(rawDataUrl, file.type || 'image/png');
    }
  };
  reader.readAsDataURL(file);
}

async function onZoneFilesAttached(event) {
  const files = Array.from((event.target && event.target.files) || []);
  if (!files.length) return;
  let savedDocCount = 0;
  try {
    for (const file of files) {
      if (file.type && file.type.startsWith('image/')) {
        addImageAttachmentFromFile(file, file.name);
      } else {
        const text = await file.text();
        const clipped = text.slice(0, 24000);
        state.pending_attachments.push({
          id: 'att-' + Math.random().toString(36).substring(2, 9),
          name: file.name,
          kind: 'text',
          mimeType: file.type || 'text/plain',
          text: clipped.slice(0, 12000)
        });
        // Persist uploaded .txt / doc file immediately as a Knowledge Node on the server
        const docId = 'doc-' + Date.now().toString(36) + '-' + Math.random().toString(36).substring(2, 6);
        const activeFocus = getActiveFocusNode();
        const docNode = {
          id: docId,
          node_id: docId,
          project_id: state.active_project_id,
          node_type: 'note',
          raw_parent_id: activeFocus ? activeFocus.id : null,
          type: 'note',
          human_layer: {
            summary: file.name,
            raw_notes: clipped,
            spatial_pos: computeNonOverlappingPos(activeFocus ? [activeFocus.id] : [], 'Uploaded Docs'),
            manual_override_lock: false
          },
          ai_layer: {
            room_cluster: 'Uploaded Docs',
            source_pointer: `File:${file.name}`,
            status: 'healthy',
            foreground_urgency: 2,
            helper_notes: `Uploaded ${file.name} (${clipped.length} chars) by ${state.display_name || state.user_id || 'user'}.`,
            edges: activeFocus ? [activeFocus.id] : []
          },
          human_notes: clipped,
          ai_explanation: `Saved document "${file.name}" (${clipped.length} chars).`,
          docMemoryRef: {
            docId: `doc:${file.name}`,
            sectionId: `sec-${docId}`,
            sectionTitle: file.name,
            startOffset: 0,
            endOffset: clipped.length,
            pointerLabel: `📄 ${file.name} §0-${clipped.length}`
          },
          chat_history: [{
            role: 'ai',
            text: `📄 Saved "${file.name}" to Knowledge Map & exocortex_nodes.json.`,
            pseudocode: '',
            staged_fix: ''
          }]
        };
        ensureV32NodeFields(docNode);
        if (activeFocus) {
          ensureV32NodeFields(activeFocus);
          if (!activeFocus.ai_layer.edges.includes(docId)) activeFocus.ai_layer.edges.push(docId);
        }
        touchNodeSyncMeta(docNode, 'human_file_upload', {
          action: 'create',
          summary: `Uploaded file "${file.name}"`
        });
        state.nodes.push(docNode);
        if (clipped.length > 450 && typeof splitLongNodeIntoKnowledgeCards === 'function') {
          const splitCards = splitLongNodeIntoKnowledgeCards(docId, { silent: true, batch: true });
          const firstFocus = (splitCards && splitCards[0]) ? splitCards[0].id : docId;
          state.active_focus = firstFocus;
          state.activeFocusNodeId = firstFocus;
          state.zone_pinned_id = firstFocus;
        } else {
          state.active_focus = docId;
          state.activeFocusNodeId = docId;
          state.zone_pinned_id = docId;
        }
        savedDocCount++;
      }
    }
    renderPendingAttachments();
    if (savedDocCount > 0) {
      indexDocumentMemorySections(state.nodes);
      evaluateProblemConnectors();
      evaluatePredictiveBlindSpots();
      stepWebAiLayout('thought_ingested', { skipRender: true });
      renderAll();
    }
  } finally {
    event.target.value = '';
  }
}

function removePendingAttachment(attId) {
  state.pending_attachments = (state.pending_attachments || []).filter(a => a.id !== attId);
  renderPendingAttachments();
}

function renderPendingAttachments() {
  const tray = document.getElementById('zone_attachments_preview');
  if (!tray) return;
  const list = state.pending_attachments || [];
  if (!list.length) {
    tray.style.display = 'none';
    tray.innerHTML = '';
    return;
  }
  tray.style.display = 'flex';
  tray.innerHTML = list.map(a => a.kind === 'image'
    ? `<div class="att-thumb-chip"><img src="${a.dataUrl}" alt="${escapeHtml(a.name)}" /><span>${escapeHtml(a.name.slice(0, 16))}</span><button type="button" class="att-remove-btn" onclick="removePendingAttachment('${a.id}')">✕</button></div>`
    : `<div class="att-file-chip"><span>📄 ${escapeHtml(a.name)}</span><button type="button" class="att-remove-btn" onclick="removePendingAttachment('${a.id}')">✕</button></div>`
  ).join('');
}

function buildGeminiPartsWithAttachments(basePrompt, attachments) {
  const parts = [{ text: basePrompt }];
  (attachments || []).forEach(att => {
    if (att.kind === 'image' && att.base64) {
      parts.push({ inline_data: { mime_type: att.mimeType || 'image/png', data: att.base64 } });
    } else if (att.kind === 'text' && att.text) {
      parts.push({ text: `\n=== ATTACHED SOURCE FILE: ${att.name} ===\n${att.text}` });
    }
  });
  return parts;
}

function clearZoneScratchpad() {
  const txt = document.getElementById('raw_input');
  if (txt) txt.value = '';
  localStorage.removeItem('exocortex_zone_scratchpad');
  localStorage.removeItem('penny_brain_dump');
}

// Canvas Setup
let canvas, ctx;
function initCanvas() {
  canvas = document.getElementById('web_canvas');
  if (canvas) {
    ctx = canvas.getContext('2d');
  }
}

function getProjectStorageKey(projectId = state.active_project_id) {
  return projectId === 'Penny_Self_Target' ? `${STORAGE_KEY}_target_penny` : STORAGE_KEY;
}

function mergeNodesLWWClient(localNodes, serverNodes, opts = {}) {
  const serverOnline = Boolean(opts.serverOnline);
  const byId = new Map();
  (serverNodes || []).forEach(n => { if (n && (n.node_id || n.id)) byId.set(n.node_id || n.id, n); });
  (localNodes || []).forEach(loc => {
    const id = loc && (loc.node_id || loc.id);
    if (!id) return;
    const srv = byId.get(id);
    if (!srv) {
      // If server is online and authoritative, do not resurrect unpacked/deleted merged-* or knode-* ghosts from localStorage
      if (serverOnline && (id.startsWith('merged-') || id.startsWith('knode-'))) return;
      byId.set(id, loc);
      return;
    }
    const tLoc = Date.parse((loc.sync_meta && loc.sync_meta.updated_at) || 0) || 0;
    const tSrv = Date.parse((srv.sync_meta && srv.sync_meta.updated_at) || 0) || 0;
    const devLoc = (loc.sync_meta && loc.sync_meta.device_id) || 'pc';
    const devSrv = (srv.sync_meta && srv.sync_meta.device_id) || 'pc';
    const sigLoc = `${loc.human_layer?.summary || ''}|${loc.human_layer?.raw_notes || ''}|${loc.human_notes || ''}|${loc.ai_layer?.code_snippet || ''}`;
    const sigSrv = `${srv.human_layer?.summary || ''}|${srv.human_layer?.raw_notes || ''}|${srv.human_notes || ''}|${srv.ai_layer?.code_snippet || ''}`;
    if (devLoc !== devSrv && Math.abs(tLoc - tSrv) <= 600000 && tLoc > 0 && tSrv > 0 && sigLoc !== sigSrv) {
      const winner = tLoc >= tSrv ? loc : srv;
      const loser = tLoc >= tSrv ? srv : loc;
      ensureV32NodeFields(winner);
      winner.sync_meta.conflict_copy = {
        device_id: loser.sync_meta?.device_id || 'other',
        updated_at: loser.sync_meta?.updated_at || new Date().toISOString(),
        summary: loser.human_layer?.summary || '',
        human_notes: loser.human_notes || '',
        raw_notes: loser.human_layer?.raw_notes || '',
        code_snippet: loser.ai_layer?.code_snippet || ''
      };
      winner.verify_emotion.status = 'DEVICE_CONFLICT';
      winner.verify_emotion.urgency = 3;
      winner.ai_layer.foreground_urgency = 3;
      byId.set(id, winner);
      return;
    }
    if (tLoc > tSrv) byId.set(id, loc);
    else if (tLoc === tSrv && loc.resolved && !srv.resolved) byId.set(id, loc);
  });
  return Array.from(byId.values());
}

function safeSaveNodesToLocalStorage(storeKey, nodes) {
  if (!storeKey || !Array.isArray(nodes)) return;
  try {
    localStorage.setItem(storeKey, JSON.stringify(nodes));
    return;
  } catch (_) {}
  try {
    const compacted = nodes.map(n => {
      if (!n || typeof n !== 'object') return n;
      const copy = { ...n };
      if (copy.verify_emotion && Array.isArray(copy.verify_emotion.receipts_ledger)) {
        copy.verify_emotion = {
          ...copy.verify_emotion,
          receipts_ledger: copy.verify_emotion.receipts_ledger.slice(-5).map(r => r ? { ...r, prevSnapshot: null } : r)
        };
      }
      if (Array.isArray(copy.chat_history) && copy.chat_history.length > 4) {
        copy.chat_history = copy.chat_history.slice(-4).map(m => m ? { ...m, images: [] } : m);
      }
      return copy;
    });
    localStorage.setItem(storeKey, JSON.stringify(compacted));
    return;
  } catch (_) {}
  try {
    const activeOnly = nodes.filter(n => n && (n.project_id || 'Auto_Pitcher') === state.active_project_id);
    localStorage.setItem(storeKey, JSON.stringify(activeOnly.map(n => ({
      ...n,
      chat_history: Array.isArray(n.chat_history) ? n.chat_history.slice(-2).map(m => ({ ...m, images: [] })) : [],
      verify_emotion: n.verify_emotion ? { ...n.verify_emotion, receipts_ledger: [] } : undefined
    }))));
  } catch (_) {}
}

// Fetch nodes from backend with partition-safe LWW merge & DOGFOOD_GUARD (:3001 for Penny_Self_Target)
async function loadNodes() {
  if (isConsoleBridgeEnabled()) {
    const Engine = window.ExocortexEngine;
    loadLocalConsoleStateBridge();
    const hostedOnFb = typeof isHostedOnFirebase === 'function' && isHostedOnFirebase();
    let fetched = false;
    if (!hostedOnFb) {
      try {
        const res = await consoleServerFetch('/api/console/state');
        if (res && res.ok) {
          const data = await res.json().catch(() => null);
          if (data && data.state) {
            state.console_state = Engine.mergeConsoleStateLWW(state.console_state, data.state);
            saveLocalConsoleStateBridge(state.console_state);
            fetched = true;
            updateSyncStatusUI(true);
          }
        }
      } catch (_) {
        updateSyncStatusUI(false);
      }
    }
    if (getFirebaseDbUrl() && getFirebaseAuthState()) {
      try {
        const res = await firebaseAuthedFetch(`${getRtdbNamespace()}/console.json`);
        if (res && res.ok) {
          const remote = await res.json().catch(() => null);
          if (remote && typeof remote === 'object') {
            state.console_state = Engine.mergeConsoleStateLWW(state.console_state, remote);
            saveLocalConsoleStateBridge(state.console_state);
            updateFirebaseStatusUI('● Cloud Console Synced', 'var(--success)');
            if (fetched && !hostedOnFb) {
              await consoleServerFetch('/api/console/sync', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ state: state.console_state })
              }).catch(() => {});
            }
          }
        }
      } catch (_) {}
    }
    if (!fetched && hostedOnFb) {
      updateSyncStatusUI(Boolean(getFirebaseAuthState()));
    }
    projectConsoleStateToVisualNodes(state.console_state);
    if (typeof populateProjectSwitcherDropdown === 'function') populateProjectSwitcherDropdown();
    if (typeof hydrateGlobalAuditLedgerFromNodes === 'function') hydrateGlobalAuditLedgerFromNodes();
    if (typeof renderAuditLedgerPanel === 'function') renderAuditLedgerPanel();
    return;
  }

  const isDogfood = state.active_project_id === 'Penny_Self_Target';
  const baseUrl = getServerBaseUrl(state.active_project_id);
  const storeKey = getProjectStorageKey(state.active_project_id);
  const otherPartition = (state.nodes || []).filter(n =>
    isDogfood ? (n.project_id !== 'Penny_Self_Target') : (n.project_id === 'Penny_Self_Target')
  );

  let localNodes = [];
  try {
    const rawLocal = localStorage.getItem(storeKey);
    if (rawLocal) localNodes = JSON.parse(rawLocal);
  } catch (e) { localNodes = []; }

  let fetched = false;
  let activePartition = [];
  let hasNewerOfflineOrCloudEdits = false;
  const hostedOnFb = typeof isHostedOnFirebase === 'function' && isHostedOnFirebase();
  if (!hostedOnFb) {
    try {
      let res = await fetch(`${baseUrl}/api/nodes`);
      if (!res.ok) res = await fetch(`${baseUrl}/nodes`);
      if (res.ok) {
        const serverData = await res.json();
        const srvList = Array.isArray(serverData) ? serverData : [];
        const srvTimeById = new Map(srvList.map(s => [s.node_id || s.id, Date.parse(s.sync_meta?.updated_at || 0) || 0]));
        hasNewerOfflineOrCloudEdits = localNodes.some(loc => {
          const id = loc && (loc.node_id || loc.id);
          const tLoc = Date.parse(loc?.sync_meta?.updated_at || 0) || 0;
          const tSrv = srvTimeById.get(id) || 0;
          return id && (!srvTimeById.has(id) || tLoc > tSrv);
        });
        activePartition = mergeNodesLWWClient(localNodes, srvList, { serverOnline: true });
        fetched = true;
        safeSaveNodesToLocalStorage(storeKey, activePartition);
        updateSyncStatusUI(true);
      }
    } catch (err) {
      console.warn('Network fetch failed (or running on file://). Falling back to LocalStorage.');
    }
  }

  // V3.6 / Phase 18 & 20: 24/7 Firebase Cloud Relay pull & merge
  const cloudNodes = await pullFromFirebaseCloud();
  if (!fetched) {
    if (Array.isArray(cloudNodes) && cloudNodes.length && localNodes && localNodes.length) {
      activePartition = mergeNodesLWWClient(localNodes, cloudNodes, { serverOnline: false });
      safeSaveNodesToLocalStorage(storeKey, activePartition);
    } else if (Array.isArray(cloudNodes) && cloudNodes.length) {
      activePartition = cloudNodes;
      safeSaveNodesToLocalStorage(storeKey, activePartition);
    } else if (localNodes && localNodes.length) {
      activePartition = localNodes;
    } else if (!isDogfood) {
      activePartition = structuredClone(DEFAULT_SEED_NODES);
      safeSaveNodesToLocalStorage(storeKey, activePartition);
    } else {
      activePartition = [];
    }
    updateSyncStatusUI(Boolean(hostedOnFb && getFirebaseAuthState()));
  } else if (Array.isArray(cloudNodes) && cloudNodes.length) {
    const preSig = JSON.stringify(activePartition.map(n => n.id + ':' + (n.sync_meta?.updated_at || '')));
    activePartition = mergeNodesLWWClient(cloudNodes, activePartition, { serverOnline: true });
    const postSig = JSON.stringify(activePartition.map(n => n.id + ':' + (n.sync_meta?.updated_at || '')));
    if (preSig !== postSig) hasNewerOfflineOrCloudEdits = true;
    safeSaveNodesToLocalStorage(storeKey, activePartition);
  }

  state.nodes = [...otherPartition, ...activePartition];
  ensureAllNodesV32();
  if (Array.isArray(cloudNodes) && cloudNodes.length === 0 && activePartition.length > 0 && getFirebaseAuthState()) {
    pushToFirebaseCloud(activePartition).catch(() => {});
  }
  if (typeof populateProjectSwitcherDropdown === 'function') populateProjectSwitcherDropdown();
  if (typeof hydrateGlobalAuditLedgerFromNodes === 'function') hydrateGlobalAuditLedgerFromNodes();
  if (typeof renderAuditLedgerPanel === 'function') renderAuditLedgerPanel();
  const projNodes = getProjectNodes();
  if (state.active_focus && !projNodes.some(n => n.id === state.active_focus)) {
    state.active_focus = null;
  }
  evaluateProblemConnectors();
  evaluatePredictiveBlindSpots();
  if (typeof syncProjectSpaceChartAndGoalRooms === 'function') syncProjectSpaceChartAndGoalRooms(state.active_project_id);
  if (fetched && hasNewerOfflineOrCloudEdits) {
    // Auto-push offline mobile / cloud edits back to PC disk on reconnect
    syncState();
  }
}

function updateSyncStatusUI(isLive) {
  state.server_online = Boolean(isLive);
  const statusEl = document.getElementById('sync_status');
  if (statusEl) {
    const hostedOnFb = typeof isHostedOnFirebase === 'function' && isHostedOnFirebase();
    if (hostedOnFb) {
      if (typeof getFirebaseAuthState === 'function' && getFirebaseAuthState()) {
        statusEl.textContent = '● Firebase Cloud Live';
        statusEl.style.color = 'var(--success)';
      } else {
        statusEl.textContent = '🔒 Sign In Required';
        statusEl.style.color = '#B45309';
      }
      return;
    }
    if (isLive) {
      if (state.active_project_id === 'Penny_Self_Target') {
        statusEl.textContent = '● Safe Clone (:3001) Live Sync';
      } else {
        statusEl.textContent = state.sse_connected ? '● Local + Cloud Live Sync' : '● Local Server Connected';
      }
      statusEl.style.color = 'var(--success)';
    } else {
      statusEl.textContent = (typeof getFirebaseAuthState === 'function' && getFirebaseAuthState())
        ? '● Firebase Cloud Mode'
        : '● Offline Browser Mode';
      statusEl.style.color = (typeof getFirebaseAuthState === 'function' && getFirebaseAuthState())
        ? 'var(--success)'
        : '#B45309';
    }
  }
}

let _pennyEventSource = null;
let _pennyHealthPollTimer = null;

async function pullServerDiffAndRefresh(reason = 'sse_push') {
  if (state._pulling_server_diff) return;
  state._pulling_server_diff = true;
  try {
    if (isConsoleBridgeEnabled()) {
      const res = await consoleServerFetch('/api/console/state');
      if (!res || !res.ok) return;
      const data = await res.json().catch(() => null);
      if (data && data.state) {
        state.console_state = window.ExocortexEngine.mergeConsoleStateLWW(state.console_state, data.state);
        saveLocalConsoleStateBridge(state.console_state);
        projectConsoleStateToVisualNodes(state.console_state);
        if (typeof populateProjectSwitcherDropdown === 'function') populateProjectSwitcherDropdown();
        updateSyncStatusUI(true);
        scheduleRender(reason);
      }
      return;
    }
    const baseUrl = getServerBaseUrl(state.active_project_id);
    const res = await fetch(`${baseUrl}/api/nodes`);
    if (!res.ok) return;
    const srvList = await res.json();
    if (!Array.isArray(srvList)) return;
    const isDogfood = state.active_project_id === 'Penny_Self_Target';
    const otherPartition = (state.nodes || []).filter(n =>
      isDogfood ? (n.project_id !== 'Penny_Self_Target') : (n.project_id === 'Penny_Self_Target')
    );
    const localPartition = (state.nodes || []).filter(n =>
      isDogfood ? (n.project_id === 'Penny_Self_Target') : (n.project_id !== 'Penny_Self_Target')
    );
    const mergedActive = mergeNodesLWWClient(localPartition, srvList, { serverOnline: true });
    state.nodes = [...otherPartition, ...mergedActive];
    ensureAllNodesV32();
    if (typeof syncProjectSpaceChartAndGoalRooms === 'function') {
      syncProjectSpaceChartAndGoalRooms(state.active_project_id);
    }
    updateSyncStatusUI(true);
    scheduleRender(reason);
  } catch (_) {
  } finally {
    state._pulling_server_diff = false;
  }
}

async function startLiveServerEventStream() {
  if (typeof window === 'undefined' || typeof EventSource === 'undefined') return;
  if (typeof isHostedOnFirebase === 'function' && isHostedOnFirebase()) return;
  const baseUrl = getServerBaseUrl(state.active_project_id);
  const pid = encodeURIComponent(state.active_project_id || 'Auto_Pitcher');
  const token = (typeof getValidFirebaseIdToken === 'function') ? await getValidFirebaseIdToken() : null;
  if (!token && typeof getFirebaseAuthState === 'function' && !getFirebaseAuthState()) return;
  try {
    if (_pennyEventSource) {
      _pennyEventSource.close();
      _pennyEventSource = null;
    }
    const tokenSuffix = token ? `&token=${encodeURIComponent(token)}` : '';
    const es = new EventSource(`${baseUrl}/api/events?project_id=${pid}${tokenSuffix}`);
    _pennyEventSource = es;
    es.addEventListener('state_update', (ev) => {
      state.sse_connected = true;
      updateSyncStatusUI(true);
      try {
        const data = JSON.parse(ev.data || '{}');
        if (data.type === 'console_update') {
          pullServerDiffAndRefresh('sse_console_update');
          return;
        }
        if (data.stateHash && data.stateHash !== state.server_state_hash) {
          const hadHash = Boolean(state.server_state_hash);
          state.server_state_hash = data.stateHash;
          if (hadHash && data.type !== 'connected') {
            pullServerDiffAndRefresh(`sse_${data.type || 'update'}`);
          }
        }
      } catch (_) {}
    });
    es.onopen = () => {
      state.sse_connected = true;
      updateSyncStatusUI(true);
    };
    es.onerror = () => {
      state.sse_connected = false;
    };
  } catch (_) {}

  if (!_pennyHealthPollTimer) {
    _pennyHealthPollTimer = setInterval(async () => {
      try {
        const bUrl = getServerBaseUrl(state.active_project_id);
        const res = await fetch(`${bUrl}/health?project_id=${encodeURIComponent(state.active_project_id || 'Auto_Pitcher')}`);
        if (!res.ok) {
          updateSyncStatusUI(false);
          return;
        }
        const h = await res.json();
        updateSyncStatusUI(true);
        if (h && h.stateHash && state.server_state_hash && h.stateHash !== state.server_state_hash) {
          state.server_state_hash = h.stateHash;
          await pullServerDiffAndRefresh('health_hash_diff');
        } else if (h && h.stateHash && !state.server_state_hash) {
          state.server_state_hash = h.stateHash;
        }
      } catch (_) {
        updateSyncStatusUI(false);
      }
    }, 12000);
  }
}

async function syncState(opts = {}) {
  if (isConsoleBridgeEnabled() && state.console_state) {
    saveLocalConsoleStateBridge(state.console_state);
    const hostedOnFb = typeof isHostedOnFirebase === 'function' && isHostedOnFirebase();
    if (!hostedOnFb) {
      try {
        const res = await consoleServerFetch('/api/console/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ state: state.console_state })
        });
        const data = await res.json().catch(() => null);
        if (res.ok && data && data.state) {
          saveLocalConsoleStateBridge(data.state);
          projectConsoleStateToVisualNodes(state.console_state);
        }
      } catch (_) {}
    }
    if (getFirebaseDbUrl() && getFirebaseAuthState()) {
      await firebaseAuthedFetch(`${getRtdbNamespace()}/console.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(state.console_state)
      }).catch(() => {});
    }
    if (typeof pushCloudStateToFirebase === 'function') pushCloudStateToFirebase().catch(() => {});
    return;
  }

  const isDogfood = state.active_project_id === 'Penny_Self_Target';
  const storeKey = getProjectStorageKey(state.active_project_id);
  const payloadNodes = isDogfood
    ? state.nodes.filter(n => n.project_id === 'Penny_Self_Target')
    : state.nodes.filter(n => n.project_id !== 'Penny_Self_Target');
  const otherPartition = isDogfood
    ? state.nodes.filter(n => n.project_id !== 'Penny_Self_Target')
    : state.nodes.filter(n => n.project_id === 'Penny_Self_Target');

  safeSaveNodesToLocalStorage(storeKey, payloadNodes);
  const baseUrl = getServerBaseUrl(state.active_project_id);

  if (!(typeof isHostedOnFirebase === 'function' && isHostedOnFirebase())) {
    try {
      let res = await fetch(`${baseUrl}/api/nodes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          project_id: state.active_project_id,
          device_id: state.device_id,
          replace_project: Boolean(opts && opts.replaceProject),
          nodes: payloadNodes
        })
      });
      if (res.status === 404) {
        res = await fetch(`${baseUrl}/sync`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            project_id: state.active_project_id,
            device_id: state.device_id,
            replace_project: Boolean(opts && opts.replaceProject),
            nodes: payloadNodes
          })
        });
      }
      const result = await res.json();
      if (res.ok && result.ok && Array.isArray(result.nodes)) {
        state.nodes = [...otherPartition, ...result.nodes];
        safeSaveNodesToLocalStorage(storeKey, result.nodes);
        if (Array.isArray(result.conflicts) && result.conflicts.length) {
          renderRoomsWikiCard();
          renderRoomsQueueList();
        }
      }
    } catch (err) {
      console.log('LocalStorage synced. (Offline or standalone file://)');
    }
  }
  pushToFirebaseCloud(payloadNodes).catch(() => {});
  if (typeof pushCloudStateToFirebase === 'function') pushCloudStateToFirebase().catch(() => {});
}

// V3.6 / Phase 18, 20 & Firebase Hosting Native Auth: 24/7 Firebase Realtime DB Authenticated REST Bridge (Zero SDK)
const FIREBASE_AUTH_STORAGE_KEY = 'exocortex_firebase_auth_v1';
const FIREBASE_WEB_API_KEY_STORAGE = 'exocortex_firebase_web_api_key';
let _firebaseRefreshPromise = null;

function isHostedOnFirebase() {
  try {
    const h = (typeof window !== 'undefined' && window.location && window.location.hostname) || '';
    return /\.(web\.app|firebaseapp\.com)$/i.test(h);
  } catch (_) {
    return false;
  }
}

async function bootstrapFirebaseHostingConfig() {
  try {
    const rawFetch = (typeof window !== 'undefined' && window._origPennyFetch) || fetch;
    const res = await rawFetch('/__/firebase/init.json');
    if (res && res.ok) {
      const cfg = await res.json().catch(() => null);
      if (cfg && cfg.apiKey) {
        localStorage.setItem(FIREBASE_WEB_API_KEY_STORAGE, String(cfg.apiKey).trim());
      }
      if (cfg && cfg.databaseURL) {
        localStorage.setItem('exocortex_firebase_db_url', String(cfg.databaseURL).trim().replace(/\/+$/, ''));
      }
      updateFirebaseAuthUI();
      return cfg;
    }
  } catch (_) {}
  return null;
}

async function pushCloudSettingsToFirebase(patch = {}) {
  const fbUrl = getFirebaseDbUrl();
  if (!fbUrl || !getFirebaseAuthState()) return false;
  try {
    const payload = Object.assign({}, patch, { updated_at: new Date().toISOString() });
    const res = await firebaseAuthedFetch(`${getRtdbNamespace()}/settings.json`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    return Boolean(res && res.ok);
  } catch (_) {
    return false;
  }
}

async function pullCloudSettingsFromFirebase() {
  const fbUrl = getFirebaseDbUrl();
  if (!fbUrl || !getFirebaseAuthState()) return null;
  try {
    const res = await firebaseAuthedFetch(`${getRtdbNamespace()}/settings.json`);
    if (!res || !res.ok) return null;
    const data = await res.json();
    if (data && typeof data === 'object' && data.gemini_api_key && !localStorage.getItem('exocortex_gemini_key')) {
      localStorage.setItem('exocortex_gemini_key', String(data.gemini_api_key).trim());
      if (typeof updateGeminiKeyStatusUI === 'function') updateGeminiKeyStatusUI(true);
      if (typeof updateZoneAiStatusPill === 'function') updateZoneAiStatusPill(true);
    }
    return data;
  } catch (_) {
    return null;
  }
}

function getFirebaseDbUrl() {
  return String(localStorage.getItem('exocortex_firebase_db_url') || DEFAULT_FIREBASE_DB_URL || '').trim().replace(/\/+$/, '');
}

function getFirebaseWebApiKey() {
  return String(localStorage.getItem(FIREBASE_WEB_API_KEY_STORAGE) || '').trim();
}

function getFirebaseAuthState() {
  try {
    const raw = localStorage.getItem(FIREBASE_AUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || (!parsed.idToken && !parsed.refreshToken)) return null;
    return parsed;
  } catch (_) {
    return null;
  }
}

function saveFirebaseAuthState(authObj) {
  try {
    if (!authObj) {
      localStorage.removeItem(FIREBASE_AUTH_STORAGE_KEY);
    } else {
      localStorage.setItem(FIREBASE_AUTH_STORAGE_KEY, JSON.stringify({
        email: String(authObj.email || ''),
        uid: String(authObj.uid || ''),
        idToken: String(authObj.idToken || ''),
        refreshToken: String(authObj.refreshToken || ''),
        expiresAt: Number(authObj.expiresAt || 0)
      }));
    }
  } catch (_) {}
  updateFirebaseAuthUI();
}

function clearFirebaseAuthState() {
  saveFirebaseAuthState(null);
}

function updateFirebaseStatusUI(text, color = 'var(--text-muted)') {
  const el = document.getElementById('firebase_sync_status');
  if (el) { el.textContent = text; el.style.color = color; }
}

function updateFirebaseAuthUI(customMsg = null, customColor = null) {
  const statusEl = document.getElementById('firebase_auth_status');
  const signOutBtn = document.getElementById('btn_firebase_signout');
  const headerSignOutBtn = document.getElementById('btn_header_signout');
  const emailInput = document.getElementById('firebase_auth_email_input');
  const apiKeyInput = document.getElementById('firebase_web_api_key_input');
  const modalKeyDetails = document.getElementById('fb_modal_key_details');
  const modalKeyInput = document.getElementById('fb_modal_api_key');
  const modalEmailInput = document.getElementById('fb_modal_email');
  const auth = getFirebaseAuthState();
  const savedKey = getFirebaseWebApiKey();

  if (apiKeyInput && !apiKeyInput.value && savedKey) apiKeyInput.value = savedKey;
  if (modalKeyInput && !modalKeyInput.value && savedKey) modalKeyInput.value = savedKey;
  if (modalKeyDetails) {
    modalKeyDetails.style.display = savedKey ? 'none' : 'block';
    modalKeyDetails.open = !savedKey;
  }
  if (emailInput && !emailInput.value && auth && auth.email) emailInput.value = auth.email;
  if (modalEmailInput && !modalEmailInput.value && auth && auth.email) modalEmailInput.value = auth.email;
  if (signOutBtn) signOutBtn.style.display = auth ? 'inline-block' : 'none';
  if (headerSignOutBtn) headerSignOutBtn.style.display = auth ? 'inline-block' : 'none';

  if (auth && auth.email) {
    state.user_id = auth.uid || auth.email;
    state.display_name = auth.email.split('@')[0] || 'user';
    if (typeof updateUserBadgeUI === 'function') updateUserBadgeUI();
  }

  if (!statusEl) return;
  if (customMsg) {
    statusEl.textContent = customMsg;
    statusEl.style.color = customColor || 'var(--text-muted)';
    return;
  }
  if (auth && auth.email) {
    const shortUid = auth.uid ? ` (UID: ${auth.uid.slice(0, 8)}…)` : '';
    statusEl.textContent = `✅ Signed in as ${auth.email}${shortUid}`;
    statusEl.title = auth.uid ? `Full Firebase UID: ${auth.uid}` : '';
    statusEl.style.color = 'var(--success)';
  } else {
    statusEl.textContent = '🔒 Not signed in';
    statusEl.title = '';
    statusEl.style.color = '#B45309';
  }
}

function showFirebaseLoginOverlay(message = '') {
  const overlay = document.getElementById('firebase_login_overlay');
  const statusEl = document.getElementById('fb_modal_status');
  const keyDetails = document.getElementById('fb_modal_key_details');
  const keyInput = document.getElementById('fb_modal_api_key');
  const savedKey = getFirebaseWebApiKey();
  if (keyInput && !keyInput.value && savedKey) keyInput.value = savedKey;
  if (keyDetails) {
    keyDetails.style.display = savedKey ? 'none' : 'block';
    keyDetails.open = !savedKey;
  }
  if (statusEl) {
    statusEl.textContent = message || '';
    statusEl.style.color = message ? '#DC2626' : '#B45309';
  }
  if (overlay) overlay.style.display = 'flex';
}

function hideFirebaseLoginOverlay() {
  const overlay = document.getElementById('firebase_login_overlay');
  if (overlay) overlay.style.display = 'none';
}

async function performFirebaseSignIn(apiKeyRaw, emailRaw, passwordRaw, statusTargetId = null) {
  let apiKey = String(apiKeyRaw || getFirebaseWebApiKey() || '').trim();
  if (!apiKey && typeof bootstrapFirebaseHostingConfig === 'function') {
    await bootstrapFirebaseHostingConfig();
    apiKey = getFirebaseWebApiKey();
  }
  const email = String(emailRaw || '').trim();
  const password = String(passwordRaw || '');
  const setStatus = (msg, color) => {
    updateFirebaseAuthUI(msg, color);
    if (statusTargetId) {
      const el = document.getElementById(statusTargetId);
      if (el) { el.textContent = msg; el.style.color = color; }
    }
  };

  if (!apiKey) {
    setStatus('⚠️ Open "One-Time Setup" below and paste your Firebase Web API Key once.', '#DC2626');
    const kd = document.getElementById('fb_modal_key_details');
    if (kd) kd.open = true;
    return false;
  }
  if (!email || !password) {
    setStatus('⚠️ Enter both your email and password.', '#DC2626');
    return false;
  }

  localStorage.setItem(FIREBASE_WEB_API_KEY_STORAGE, apiKey);
  setStatus('🔄 Signing in...', '#D97706');
  try {
    const rawFetch = window._origPennyFetch || fetch;
    const res = await rawFetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.idToken) {
      const errCode = data && data.error && data.error.message ? data.error.message : `HTTP_${res.status}`;
      setStatus(`❌ ${formatFirebaseAuthError(errCode)}`, '#DC2626');
      return false;
    }
    const expiresSec = Math.max(60, Number(data.expiresIn || 3600));
    saveFirebaseAuthState({
      email: data.email || email,
      uid: data.localId || '',
      idToken: data.idToken,
      refreshToken: data.refreshToken || '',
      expiresAt: Date.now() + expiresSec * 1000
    });
    const pw1 = document.getElementById('firebase_auth_password_input');
    const pw2 = document.getElementById('fb_modal_password');
    if (pw1) pw1.value = '';
    if (pw2) pw2.value = '';

    // Save non-secret Firebase Web API Key once on local PC server (skipped on Firebase Hosting where /__/firebase/init.json auto-serves it)
    if (!isHostedOnFirebase()) {
      try {
        await fetch(`${getServerBaseUrl(state.active_project_id)}/api/firebase-config`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${data.idToken}` },
          body: JSON.stringify({ firebaseWebApiKey: apiKey, firebaseDbUrl: getFirebaseDbUrl() })
        });
      } catch (_) {}
    }

    hideFirebaseLoginOverlay();
    updateFirebaseStatusUI('🔄 Syncing...', '#D97706');
    if (typeof probeServerAndLoadSession === 'function') await probeServerAndLoadSession();
    if (typeof pullCloudSettingsFromFirebase === 'function') await pullCloudSettingsFromFirebase();
    if (typeof loadNodes === 'function') await loadNodes();
    if (typeof syncState === 'function') await syncState();
    if (typeof startLiveServerEventStream === 'function') startLiveServerEventStream();
    if (typeof renderAll === 'function') renderAll();
    updateFirebaseStatusUI('● Cloud Sync Active (Locked & Signed In)', 'var(--success)');
    return true;
  } catch (_) {
    setStatus('❌ Could not reach Firebase login (check internet).', '#DC2626');
    return false;
  }
}

async function signInFirebaseFromModal() {
  const apiKey = document.getElementById('fb_modal_api_key')?.value || getFirebaseWebApiKey();
  const email = document.getElementById('fb_modal_email')?.value || '';
  const password = document.getElementById('fb_modal_password')?.value || '';
  return await performFirebaseSignIn(apiKey, email, password, 'fb_modal_status');
}

async function saveAllowedGuestUids() {
  const input = document.getElementById('firebase_guest_uids_input');
  const statusEl = document.getElementById('firebase_guest_status');
  const raw = String(input ? input.value : '').trim();
  const list = raw ? raw.split(/[\s,]+/).map(s => s.trim()).filter(Boolean) : [];
  try {
    const res = await fetch(`${getServerBaseUrl(state.active_project_id)}/api/firebase-config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ allowedFirebaseUids: list })
    });
    if (res && res.ok) {
      if (statusEl) { statusEl.textContent = `✅ Saved (${list.length} guest UID${list.length === 1 ? '' : 's'})`; statusEl.style.color = 'var(--success)'; }
    } else {
      if (statusEl) { statusEl.textContent = '❌ Owner sign-in required'; statusEl.style.color = '#DC2626'; }
    }
  } catch (_) {
    if (statusEl) { statusEl.textContent = '❌ Server offline'; statusEl.style.color = '#DC2626'; }
  }
}

function isPennyBackendUrl(urlStr) {
  try {
    const s = String(urlStr || '');
    if (s.startsWith('/')) return true;
    const u = new URL(s, (typeof window !== 'undefined' && window.location) ? window.location.origin : 'http://localhost:3000');
    if (/googleapis\.com$|firebaseio\.com$/i.test(u.hostname)) return false;
    if (typeof window !== 'undefined' && window.location && u.origin === window.location.origin) return true;
    if (u.hostname === 'localhost' || u.hostname === '127.0.0.1') return true;
    if (typeof getServerBaseUrl === 'function') {
      const configured = getServerBaseUrl(state.active_project_id);
      if (configured && s.startsWith(configured)) return true;
    }
  } catch (_) {}
  return false;
}

function installPennyServerAuthFetchWrapper() {
  if (typeof window === 'undefined' || typeof window.fetch !== 'function' || window._origPennyFetch) return;
  const origFetch = window.fetch.bind(window);
  window._origPennyFetch = origFetch;
  window.fetch = async function (input, init = undefined) {
    const urlStr = typeof input === 'string' ? input : (input && input.url ? input.url : '');
    if (!isPennyBackendUrl(urlStr)) {
      return origFetch(input, init);
    }
    const buildInit = (token) => {
      const next = Object.assign({}, init || {});
      const headers = new Headers(next.headers || (typeof input !== 'string' && input && input.headers ? input.headers : undefined));
      if (token && !headers.has('Authorization')) {
        headers.set('Authorization', `Bearer ${token}`);
      }
      next.headers = headers;
      return next;
    };
    const token = await getValidFirebaseIdToken();
    let res = await origFetch(input, buildInit(token));
    if (res.status === 401 && !urlStr.includes('/health')) {
      if (token) {
        const refreshed = await getValidFirebaseIdToken({ forceRefresh: true });
        if (refreshed) {
          const retryInit = Object.assign({}, init || {});
          const retryHeaders = new Headers(retryInit.headers || undefined);
          retryHeaders.set('Authorization', `Bearer ${refreshed}`);
          retryInit.headers = retryHeaders;
          res = await origFetch(input, retryInit);
        }
      }
      if (res.status === 401) {
        showFirebaseLoginOverlay('Sign in with your Firebase account to access Penny.');
      }
    }
    return res;
  };
}
installPennyServerAuthFetchWrapper();

function formatFirebaseAuthError(code) {
  const c = String(code || '').toUpperCase();
  if (c.includes('INVALID_LOGIN_CREDENTIALS') || c.includes('INVALID_PASSWORD') || c.includes('EMAIL_NOT_FOUND')) {
    return 'Wrong email or password. Double-check your login details.';
  }
  if (c.includes('API_KEY_INVALID')) {
    return 'Firebase Web API Key looks wrong. Copy it from Firebase Project Settings → General.';
  }
  if (c.includes('OPERATION_NOT_ALLOWED')) {
    return 'Email/Password sign-in is not turned on yet in Firebase Console → Authentication.';
  }
  if (c.includes('TOO_MANY_ATTEMPTS')) {
    return 'Too many login tries. Wait a minute and try again.';
  }
  if (c.includes('USER_DISABLED')) {
    return 'This account is disabled in Firebase Authentication.';
  }
  return `Sign-in failed (${c || 'network error'}).`;
}

async function signInFirebaseAuth() {
  const apiKey = document.getElementById('firebase_web_api_key_input')?.value || getFirebaseWebApiKey();
  const email = document.getElementById('firebase_auth_email_input')?.value || '';
  const password = document.getElementById('firebase_auth_password_input')?.value || '';
  return await performFirebaseSignIn(apiKey, email, password, null);
}

function signOutFirebaseAuth() {
  clearFirebaseAuthState();
  if (_pennyEventSource) {
    try { _pennyEventSource.close(); } catch (_) {}
    _pennyEventSource = null;
  }
  const pwInput = document.getElementById('firebase_auth_password_input');
  if (pwInput) pwInput.value = '';
  const modalPw = document.getElementById('fb_modal_password');
  if (modalPw) modalPw.value = '';
  updateFirebaseStatusUI('🔒 Cloud Sync: Signed Out', '#B45309');
  showFirebaseLoginOverlay('Signed out. Sign in with your Firebase account or Guest account.');
}

async function refreshFirebaseIdToken() {
  if (_firebaseRefreshPromise) return _firebaseRefreshPromise;
  const auth = getFirebaseAuthState();
  const apiKey = getFirebaseWebApiKey();
  if (!auth || !auth.refreshToken || !apiKey) return null;

  _firebaseRefreshPromise = (async () => {
    try {
      const body = `grant_type=refresh_token&refresh_token=${encodeURIComponent(auth.refreshToken)}`;
      const res = await fetch(`https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(apiKey)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.id_token) {
        if (res.status === 400 || res.status === 401) {
          clearFirebaseAuthState();
          updateFirebaseStatusUI('🔒 Cloud Sync: Sign in again', '#B45309');
        }
        return null;
      }
      const expiresSec = Math.max(60, Number(data.expires_in || 3600));
      saveFirebaseAuthState({
        email: auth.email,
        uid: data.user_id || auth.uid || '',
        idToken: data.id_token,
        refreshToken: data.refresh_token || auth.refreshToken,
        expiresAt: Date.now() + expiresSec * 1000
      });
      return data.id_token;
    } catch (_) {
      return null;
    } finally {
      _firebaseRefreshPromise = null;
    }
  })();

  return _firebaseRefreshPromise;
}

async function getValidFirebaseIdToken(opts = {}) {
  const auth = getFirebaseAuthState();
  if (!auth) return null;
  if (!opts.forceRefresh && auth.idToken && Date.now() < (Number(auth.expiresAt || 0) - 120000)) {
    return auth.idToken;
  }
  return await refreshFirebaseIdToken();
}

async function firebaseAuthedFetch(path, options = {}) {
  const fbUrl = getFirebaseDbUrl();
  if (!fbUrl) return null;
  const token = await getValidFirebaseIdToken();
  const hasApiKey = Boolean(getFirebaseWebApiKey());
  if (!token && hasApiKey) {
    updateFirebaseStatusUI('🔒 Cloud Sync: Sign in required', '#B45309');
    return null;
  }

  const buildUrl = (t) => `${fbUrl}${path}${t ? `?auth=${encodeURIComponent(t)}` : ''}`;
  let res = await fetch(buildUrl(token), options);
  if (res.status === 401 && token) {
    const freshToken = await getValidFirebaseIdToken({ forceRefresh: true });
    if (freshToken) {
      res = await fetch(buildUrl(freshToken), options);
    }
  }
  if (res.status === 401 || res.status === 403) {
    updateFirebaseStatusUI('🔒 Cloud Sync locked — Sign in under ⚙ Key & Cloudflare', '#B45309');
    return res;
  }
  return res;
}

async function saveFirebaseDbUrl() {
  const input = document.getElementById('firebase_db_url_input');
  const raw = String(input ? input.value : '').trim().replace(/\/+$/, '');
  if (!raw) {
    localStorage.removeItem('exocortex_firebase_db_url');
    updateFirebaseStatusUI('Cloud Sync: Off');
    return;
  }
  if (!/^https:\/\/[a-zA-Z0-9.-]+/i.test(raw)) {
    alert('Please enter a valid https:// Firebase Realtime Database URL.');
    return;
  }
  localStorage.setItem('exocortex_firebase_db_url', raw);
  try {
    await fetch(`${getServerBaseUrl(state.active_project_id)}/api/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ firebaseDbUrl: raw })
    });
  } catch (_) {}
  updateFirebaseStatusUI('Cloud Sync: Syncing...', '#D97706');
  await loadNodes();
  await syncState();
  renderAll();
  if (getFirebaseAuthState()) {
    updateFirebaseStatusUI('● Cloud Sync Active (24/7)', 'var(--success)');
  }
}

async function pullFromFirebaseCloud() {
  const fbUrl = getFirebaseDbUrl();
  if (!fbUrl) return null;
  try {
    const res = await firebaseAuthedFetch(`${getRtdbNamespace()}/nodes.json`);
    if (!res || !res.ok) return null;
    const data = await res.json();
    const list = Array.isArray(data) ? data : (data && typeof data === 'object' ? Object.values(data) : []);
    updateFirebaseStatusUI(`● Cloud Synced (${list.length} nodes)`, 'var(--success)');
    return list;
  } catch (e) {
    updateFirebaseStatusUI('Cloud Sync: Offline', '#B45309');
    return null;
  }
}

async function pushToFirebaseCloud(nodes) {
  const fbUrl = getFirebaseDbUrl();
  if (!fbUrl || !Array.isArray(nodes)) return false;
  try {
    const res = await firebaseAuthedFetch(`${getRtdbNamespace()}/nodes.json`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(nodes)
    });
    if (res && res.ok) {
      updateFirebaseStatusUI(`● Cloud Synced (${new Date().toLocaleTimeString()})`, 'var(--success)');
      return true;
    }
  } catch (_) {
    updateFirebaseStatusUI('Cloud Sync: Queued Offline', '#B45309');
  }
  return false;
}

if (typeof window !== 'undefined' && window.addEventListener) {
  window.addEventListener('DOMContentLoaded', () => {
    const fbInput = document.getElementById('firebase_db_url_input');
    const savedFb = getFirebaseDbUrl();
    if (fbInput && savedFb) {
      fbInput.value = savedFb;
      updateFirebaseStatusUI(getFirebaseAuthState() ? '● Cloud Sync Ready' : '🔒 Cloud Sync: Sign in required', getFirebaseAuthState() ? 'var(--success)' : '#B45309');
    }
    updateFirebaseAuthUI();
    if (!getFirebaseAuthState()) {
      showFirebaseLoginOverlay();
    }
  });
  window.addEventListener('online', () => {
    if (typeof loadNodes === 'function') loadNodes().then(() => renderAll());
  });
}

async function pushCloudStateToFirebase() {
  const fbUrl = getFirebaseDbUrl();
  if (!fbUrl) return false;
  try {
    const payload = {
      active_project_id: state.active_project_id || 'Auto_Pitcher',
      active_focus: state.active_focus || null,
      jargon_level: typeof getJargonLevel === 'function' ? getJargonLevel() : 'plain_english',
      updated_at: new Date().toISOString()
    };
    const res = await firebaseAuthedFetch(`${getRtdbNamespace()}/state.json`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    return Boolean(res && res.ok);
  } catch (_) {
    return false;
  }
}

async function pullCloudStateFromFirebase() {
  const fbUrl = getFirebaseDbUrl();
  if (!fbUrl) return null;
  try {
    const res = await firebaseAuthedFetch(`${getRtdbNamespace()}/state.json`);
    if (!res || !res.ok) return null;
    const data = await res.json();
    return (data && typeof data === 'object') ? data : null;
  } catch (_) {
    return null;
  }
}

let _firebaseLiveSyncTimer = null;
let _lastCloudSyncSig = '';
async function runFirebaseLiveSyncTick() {
  const fbUrl = getFirebaseDbUrl();
  if (!fbUrl) return;
  const activeEl = document.activeElement;
  if (activeEl && ['TEXTAREA', 'INPUT'].includes(activeEl.tagName)) return;
  if (isConsoleBridgeEnabled() && getFirebaseAuthState()) {
    try {
      const res = await firebaseAuthedFetch(`${getRtdbNamespace()}/console.json`);
      if (res && res.ok) {
        const remote = await res.json().catch(() => null);
        if (remote && typeof remote === 'object') {
          const sig = `${remote.updated_at || ''}:${remote.active_project_id || ''}:${remote.active_room_id || ''}:${(remote.messages || []).length}`;
          if (sig !== _lastCloudSyncSig) {
            _lastCloudSyncSig = sig;
            state.console_state = window.ExocortexEngine.mergeConsoleStateLWW(state.console_state, remote);
            saveLocalConsoleStateBridge(state.console_state);
            projectConsoleStateToVisualNodes(state.console_state);
            if (typeof populateProjectSwitcherDropdown === 'function') populateProjectSwitcherDropdown();
            if (typeof renderAll === 'function') renderAll();
          }
        }
      }
    } catch (_) {}
    return;
  }
  const cloudNodes = await pullFromFirebaseCloud();
  const cloudState = await pullCloudStateFromFirebase();
  const sig = JSON.stringify({
    n: (cloudNodes || []).map(n => `${n.id}:${n.sync_meta?.updated_at || ''}`),
    s: cloudState ? `${cloudState.active_project_id}:${cloudState.active_focus}:${cloudState.jargon_level}` : ''
  });
  if (sig === _lastCloudSyncSig) return;
  _lastCloudSyncSig = sig;
  let changed = false;
  if (Array.isArray(cloudNodes) && cloudNodes.length) {
    const isDogfood = state.active_project_id === 'Penny_Self_Target';
    const currentPart = isDogfood
      ? state.nodes.filter(n => n.project_id === 'Penny_Self_Target')
      : state.nodes.filter(n => n.project_id !== 'Penny_Self_Target');
    const otherPart = isDogfood
      ? state.nodes.filter(n => n.project_id !== 'Penny_Self_Target')
      : state.nodes.filter(n => n.project_id === 'Penny_Self_Target');
    const merged = mergeNodesLWWClient(currentPart, cloudNodes, { serverOnline: state.server_online });
    state.nodes = [...otherPart, ...merged];
    ensureAllNodesV32();
    safeSaveNodesToLocalStorage(getProjectStorageKey(state.active_project_id), merged);
    changed = true;
  }
  if (cloudState && cloudState.active_project_id && cloudState.active_project_id !== state.active_project_id) {
    state.active_project_id = cloudState.active_project_id;
    localStorage.setItem('exocortex_active_project', state.active_project_id);
    const sel = document.getElementById('project_switcher');
    if (sel) sel.value = state.active_project_id;
    changed = true;
  }
  if (cloudState && cloudState.jargon_level && typeof getJargonLevel === 'function' && cloudState.jargon_level !== getJargonLevel()) {
    setJargonLevel(cloudState.jargon_level, { skipRender: true, skipCloudPush: true });
    changed = true;
  }
  if (changed && typeof renderAll === 'function') renderAll();
}

function startFirebaseLiveSyncLoop() {
  if (_firebaseLiveSyncTimer) clearInterval(_firebaseLiveSyncTimer);
  _firebaseLiveSyncTimer = setInterval(runFirebaseLiveSyncTick, 5000);
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('focus', () => { runFirebaseLiveSyncTick(); });
  }
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) runFirebaseLiveSyncTick();
    });
  }
}


// BFS to find undirected distance from active_focus
function computeDistances() {
  const distances = {};
  if (!state.active_focus) return distances;

  state.nodes.forEach(n => {
    distances[n.id] = Infinity;
  });

  distances[state.active_focus] = 0;
  const queue = [state.active_focus];

  while (queue.length > 0) {
    const curr = queue.shift();
    const currNode = state.nodes.find(n => n.id === curr);
    if (!currNode || !currNode.ai_layer.edges) continue;

    const currentDist = distances[curr];

    currNode.ai_layer.edges.forEach(neighborId => {
      // Find neighbor in nodes list
      const neighborNode = state.nodes.find(n => n.id === neighborId);
      if (neighborNode && distances[neighborId] === Infinity) {
        distances[neighborId] = currentDist + 1;
        queue.push(neighborId);
      }
    });
  }

  return distances;
}

// Trigger Gnosis parsing on raw input

// Toggle Auto-Place Mode
function toggleAutoPlaceMode() {
  state.auto_place_mode = !state.auto_place_mode;
  const btn = document.getElementById('btn_auto_place');
  if (btn) {
    btn.textContent = `Auto-Place Mode: ${state.auto_place_mode ? 'ON' : 'OFF'}`;
    btn.style.backgroundColor = state.auto_place_mode ? 'var(--accent-color)' : '#9CA3AF';
  }
}

function splitStructuredSpecIntoUnits(rawText) {
  if (!rawText) return [];
  // Strip noisy CRUD RECEIPT metadata blocks safely (works for both multi-line and single-line collapsed pastes)
  const cleanedDoc = String(rawText)
    .replace(/─{4,}[\s\S]*?(?:Exocortex - Architecture & Specs|(?=\s+\d{1,2}\.\s+[A-Z])|$)/g, '\n\n')
    .replace(/🤖\s*CRUD RECEIPT[\s\S]*?(?:Exocortex - Architecture & Specs|(?=\s+\d{1,2}\.\s+[A-Z])|$)/g, '\n\n')
    .replace(/Parameter\s+System Metadata\s+Agent[\s\S]*?Exocortex - Architecture & Specs/gi, '\n\n')
    .trim();

  if (typeof splitDeterministicIdeaUnits === 'function') {
    const unified = splitDeterministicIdeaUnits(cleanedDoc, { defaultRoom: 'General Specs', sourceRef: rawText });
    if (unified.length > 0) {
      return unified.map(u => ({
        title: u.title,
        body: u.raw_text,
        room_cluster: u.room_cluster,
        startOffset: u.startOffset,
        endOffset: u.endOffset,
        kind: u.kind
      }));
    }
  }

  // Normalize inline numbered headings ("... 2. 3D Web Visualization ...") & inline Label: Desc boundaries
  let normalized = cleanedDoc
    .replace(/\r\n/g, '\n')
    .replace(/\s+\|\s+/g, '\n\n')
    .replace(/(?:^|\s+)(?=\d{1,2}\.\s+[A-Z0-9][A-Za-z0-9 &\/\-()]{3,60})/g, '\n\n')
    .replace(/([.!?)\]])\s+(?=[A-Z][A-Za-z0-9 &\/\-()'"_]{2,56}:\s+[A-Z0-9"'(\[])/g, '$1\n');

  const rawLines = normalized.split(/\n+/).map(l => l.trim()).filter(Boolean);
  const units = [];
  let currentRoom = 'General Specs';
  let cursor = 0;

  const pushChunkedUnit = (rawChunk, roomName) => {
    const clean = rawChunk.replace(/^\s*(?:#{1,6}|[-*•])\s+/, '').trim();
    if (clean.length <= 5) return;
    const labelMatch = clean.match(/^([A-Z][A-Za-z0-9 &\/\-()'"_]{2,64}):\s+([\s\S]+)$/);
    const explicitTitle = labelMatch ? labelMatch[1].trim() : null;
    const bodyText = labelMatch ? labelMatch[2].trim() : clean;

    if (bodyText.length <= 550) {
      const idx = rawText.indexOf(clean.slice(0, 32), Math.max(0, cursor - 40));
      const startOffset = idx >= 0 ? idx : cursor;
      const endOffset = startOffset + clean.length;
      cursor = endOffset;
      units.push({
        title: explicitTitle || synthesizeIdeaTitle(clean),
        body: explicitTitle ? `${explicitTitle}: ${bodyText}` : bodyText,
        room_cluster: roomName,
        startOffset,
        endOffset
      });
      return;
    }

    // Split long prose chunks (>550 chars) at sentence boundaries (~380 chars each)
    const sentences = bodyText.match(/[^.!?]+[.!?]+(?:\s+|$)|[^.!?]+$/g) || [bodyText];
    let buf = '';
    let partIdx = 1;
    const flushBuf = () => {
      const piece = buf.trim();
      if (piece.length <= 5) return;
      const baseTitle = explicitTitle ? (partIdx === 1 ? explicitTitle : `${explicitTitle} (Part ${partIdx})`) : synthesizeIdeaTitle(piece);
      const idx = rawText.indexOf(piece.slice(0, 28), Math.max(0, cursor - 40));
      const startOffset = idx >= 0 ? idx : cursor;
      const endOffset = startOffset + piece.length;
      cursor = endOffset;
      units.push({
        title: baseTitle,
        body: explicitTitle && partIdx === 1 ? `${explicitTitle}: ${piece}` : piece,
        room_cluster: roomName,
        startOffset,
        endOffset
      });
      partIdx++;
      buf = '';
    };
    sentences.forEach(sent => {
      if ((buf + ' ' + sent).trim().length > 420 && buf.trim().length > 60) flushBuf();
      buf = (buf ? buf + ' ' : '') + sent.trim();
    });
    flushBuf();
  };

  rawLines.forEach(line => {
    const secMatch = line.match(/^(?:#{1,6}\s*)?(\d{1,2}\.\s+[A-Z0-9][A-Za-z0-9 &\/\-().,]{2,65})$/);
    if (secMatch) {
      currentRoom = secMatch[1].replace(/\s+/g, ' ').trim().slice(0, 48);
      return;
    }
    const inlineSecMatch = line.match(/^(\d{1,2}\.\s+[A-Z0-9][A-Za-z0-9 &\/\-()]{2,56}?)(?=\s+(?:To |The |This |A |In |When |Every |Frontend |Core |Zero-|1\.|VS |Desktop |Mobile |Header-|Interactive |Live |User |System |Four |Dynamic |Anchor |Local |[A-Z][A-Za-z0-9 &\/\-()]{1,36}:))/);
    if (inlineSecMatch) {
      currentRoom = inlineSecMatch[1].trim().slice(0, 48);
      const restStart = line.slice(inlineSecMatch[1].length).trim();
      if (restStart.length > 10) pushChunkedUnit(restStart, currentRoom);
      return;
    }
    if (/^#{1,6}\s+/.test(line) && line.length < 75 && !/:/.test(line)) {
      currentRoom = line.replace(/^#{1,6}\s+/, '').trim().slice(0, 48);
      return;
    }
    pushChunkedUnit(line, currentRoom);
  });

  if (units.length <= 1 && cleanedDoc.length > 520) {
    // V3.6 Zero-state gnosis sliding-window chunking for oversized / unpunctuated raw text blocks
    const windowSize = 420;
    const stride = 340;
    const swUnits = [];
    let pos = 0;
    let chunkIdx = 1;
    while (pos < cleanedDoc.length) {
      let end = Math.min(cleanedDoc.length, pos + windowSize);
      if (end < cleanedDoc.length) {
        const ws = cleanedDoc.lastIndexOf(' ', end);
        if (ws > pos + 180) end = ws;
      }
      const chunk = cleanedDoc.slice(pos, end).trim();
      if (chunk.length > 10) {
        swUnits.push({
          title: `${synthesizeIdeaTitle(chunk)} (Chunk ${chunkIdx})`,
          body: chunk,
          room_cluster: currentRoom,
          startOffset: pos,
          endOffset: end
        });
        chunkIdx++;
      }
      if (end >= cleanedDoc.length) break;
      pos = Math.max(pos + stride, end - 80);
    }
    if (swUnits.length > 0) return swUnits;
  }

  if (units.length === 0 && cleanedDoc.length > 0) {
    return [{ title: synthesizeIdeaTitle(cleanedDoc), body: cleanedDoc.slice(0, 550), room_cluster: currentRoom, startOffset: 0, endOffset: Math.min(550, cleanedDoc.length) }];
  }
  return units;
}

// V3.6 Zero-State Gnosis: lightweight LLM boundary parsing for unstructured/unpunctuated text blocks
async function parseZeroStateGnosisWithLlm(rawText) {
  const clean = String(rawText || '').trim();
  if (!clean) return [];
  const hasStructure = /(?:\n#{1,6}\s|\n\d+\.\s|\n[-*]\s|[.!?]\s+[A-Z])/.test(clean);
  const apiKey = typeof getEffectiveGeminiKey === 'function' ? getEffectiveGeminiKey() : '';
  if (hasStructure || !apiKey || clean.length < 180) {
    return splitStructuredSpecIntoUnits(clean);
  }
  try {
    const resp = await fetch(getGeminiEndpoint('fast'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-goog-api-key': apiKey },
      body: JSON.stringify({
        contents: [{ parts: [{ text: `Split this unpunctuated/unstructured brain-dump into atomic spec units (<=380 chars each). Return ONLY JSON array [{"title":"...","body":"...","room_cluster":"..."}].\nText:\n${clean.slice(0, 3500)}` }] }],
        generationConfig: { temperature: 0.1, responseMimeType: 'application/json' }
      })
    });
    if (resp.ok) {
      const data = await resp.json();
      const parsed = JSON.parse(data.candidates?.[0]?.content?.parts?.[0]?.text || '[]');
      if (Array.isArray(parsed) && parsed.length) {
        return parsed.map((u, idx) => ({
          title: String(u.title || synthesizeIdeaTitle(u.body || '')).slice(0, 64),
          body: String(u.body || '').trim(),
          room_cluster: String(u.room_cluster || 'General').slice(0, 48),
          startOffset: idx * 340,
          endOffset: (idx + 1) * 340
        })).filter(u => u.body.length > 5);
      }
    }
  } catch (_) {}
  return splitStructuredSpecIntoUnits(clean);
}

// Rule 2: Deterministic structural split first (headings, list items, double-newlines, explicit delimiters — never LLM)
function splitRawIntoThoughtUnits(text) {
  if (!text) return [];
  const units = splitStructuredSpecIntoUnits(text);
  return units.map(u => u.body).filter(b => b && b.length > 5);
}

// Semantic Idea Title Generator
function synthesizeIdeaTitle(text) {
  if (!text) return 'New Node Idea';

  const trimmed = text.trim();
  const labelPrefix = trimmed.match(/^([A-Z][A-Za-z0-9 &\/\-()'"_]{2,58}):\s+/);
  if (labelPrefix && trimmed.length < 1800) {
    return labelPrefix[1].trim();
  }
  const fnMatch = trimmed.match(/^(?:async\s+)?function\s+([A-Za-z0-9_$]+)\s*\(/);
  if (fnMatch) return `Function: ${fnMatch[1]}`;
  if (trimmed.length < 1500 && /^(?:function|var|let|const)\b/m.test(trimmed) && /setupAndStyleSheet_|driverSheet|Active_Drivers/i.test(trimmed)) {
    return 'Migrate Active_Drivers Sheet Schema';
  }
  if (/^(?:if|for|while|var|let|const)\b/.test(trimmed) && /\{|;/.test(trimmed)) {
    const firstCall = trimmed.match(/([A-Za-z0-9_]+_?)\s*\(/);
    return firstCall ? `Logic: ${firstCall[1]}` : 'Code Snippet Block';
  }
  
  // Strip bracketed UI fragments ([💡...], [❓...], etc.) and clean punctuation
  let cleaned = trimmed
    .replace(/\[(?:💡|❓|✅|📋|⚠️|🔴|🟠|🟢)[^\]]*\]?/g, '')
    .replace(/^[.\s,;:\-–—]+/, '')
    .replace(/[.\s,;:\-–—]+$/, '');

  // Conversational filler patterns
  const fillerRegex = /^(i want to|i want|we need to|we should|so basically|basically|make sure that|make sure|please|let's|lets|can we|trying to|the goal is to|do not|don't)\s+/i;
  
  // Repeatedly strip filler prefixes
  let lastCleaned = '';
  while (cleaned !== lastCleaned) {
    lastCleaned = cleaned;
    cleaned = cleaned.replace(fillerRegex, '').trim();
  }

  // Capitalize first letter to start title conversion cleanly
  cleaned = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);

  // Split into words
  const words = cleaned.split(/\s+/);
  if (words.length === 0) return 'New Node Idea';

  // Core high-signal acronym list to preserve capitalization
  const preservedAcronyms = ['Code.gs', 'Active_Drivers', 'Exocortex', 'Auto Pitcher', '2D', 'AI', 'UI', 'ID', 'API', 'JSON', 'DOM', 'BFS', 'UUID', 'URL', 'POST', 'GET', 'HTTP', 'MOCK', 'AST'];

  // Keep 3 to 7 core words
  const maxWords = Math.min(words.length, 7);
  const titleWords = words.slice(0, maxWords).map((word, index) => {
    // Strip trailing punctuation from word for acronym matching
    const cleanWord = word.replace(/[.,;:!?()"'`]/g, '');
    const matchedAcronym = preservedAcronyms.find(acro => acro.toLowerCase() === cleanWord.toLowerCase());

    if (matchedAcronym) {
      // Restore specific casing for our matched acronym
      return word.replace(cleanWord, matchedAcronym);
    }

    // Capitalize standard words, skip tiny prepositions unless they are the first word
    const isTinyPreposition = /^(a|an|the|and|but|or|for|nor|on|in|at|by|to|with|from|just)$/i.test(cleanWord);
    if (isTinyPreposition && index > 0) {
      return word.toLowerCase();
    }

    return word.charAt(0).toUpperCase() + word.slice(1);
  });

  return titleWords.join(' ');
}

// Structured Idea-Amplifying AI Helper Notes
function generateAmplifiedNotes(clause, activeNode, inferredType) {
  const conceptTitle = synthesizeIdeaTitle(clause);
  const parentSummary = activeNode ? activeNode.human_layer.summary : 'None';
  const parentCluster = activeNode ? activeNode.ai_layer.room_cluster : 'Autonomous Thoughts';

  return `
<strong>💡 Core Concept:</strong> [Type: ${inferredType.toUpperCase()}] ${conceptTitle} — parsed modular unit of the system logic.<br/><br/>
<strong>🔗 Connection to Current Focus:</strong> Sub-node extending parent anchor <code>${parentSummary}</code> in room cluster <i>"${parentCluster}"</i>.
  `.trim();
}

// Retroactive Retitling & Upgrading Utility
function retitleExistingNodes() {
  let updatedCount = 0;
  
  // Retitle state nodes
  state.nodes.forEach(node => {
    const isTruncated = node.human_layer.summary.endsWith('...') || node.human_layer.summary.startsWith('.') || node.human_layer.summary.length >= 34;
    if (isTruncated) {
      const originalText = node.human_layer.raw_notes || node.human_layer.summary;
      const cleanTitle = synthesizeIdeaTitle(originalText);
      node.human_layer.summary = cleanTitle;

      // Update AI layer notes with structured prompts too if generic
      if (!node.ai_layer.helper_notes || node.ai_layer.helper_notes.includes('Parsed from') || node.ai_layer.helper_notes.includes('Auto-injected')) {
        const parent = state.nodes.find(p => p.id === node.raw_parent_id);
        node.ai_layer.helper_notes = generateAmplifiedNotes(originalText, parent, node.type);
      }
      updatedCount++;
    }
  });

  // Retitle staging nodes too
  state.staging_nodes.forEach(node => {
    const isTruncated = node.human_layer.summary.endsWith('...') || node.human_layer.summary.startsWith('.') || node.human_layer.summary.length >= 34;
    if (isTruncated) {
      const originalText = node.human_layer.raw_notes || node.human_layer.summary;
      const cleanTitle = synthesizeIdeaTitle(originalText);
      node.human_layer.summary = cleanTitle;

      const parent = state.nodes.find(p => p.id === node.raw_parent_id);
      node.ai_layer.helper_notes = generateAmplifiedNotes(originalText, parent, node.type);
      updatedCount++;
    }
  });

  console.log(`[Re-Title Utility] Successfully upgraded ${updatedCount} nodes.`);
  syncState();
  renderAll();
}


// Resize the 2D canvas and node layer to fit every card + padding so no card clips on load or during AI ring repositioning.
function resizeWebCanvasToFitNodes() {
  const layer = document.getElementById('web_nodes_layer');
  const canvasEl = document.getElementById('web_canvas');
  if (!canvasEl || !layer) return;
  const nodes = typeof getProjectNodes === 'function' ? getProjectNodes() : (state.nodes || []);
  if (nodes.length === 0) return;
  let maxX = 1400, maxY = 1100;
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    const x = (n && n.human_layer && n.human_layer.spatial_pos) ? n.human_layer.spatial_pos.x : 0;
    const y = (n && n.human_layer && n.human_layer.spatial_pos) ? n.human_layer.spatial_pos.y : 0;
    const w = 260, h = 340;
    if (x + w > maxX) maxX = x + w;
    if (y + h > maxY) maxY = y + h;
  }
  if (canvasEl.width !== Math.round(maxX)) canvasEl.width = Math.round(maxX);
  if (canvasEl.height !== Math.round(maxY)) canvasEl.height = Math.round(maxY);
  canvasEl.style.width = Math.round(maxX) + 'px';
  canvasEl.style.height = Math.round(maxY) + 'px';
  layer.style.width = Math.round(maxX) + 'px';
  layer.style.height = Math.round(maxY) + 'px';
}

// Compute a non-overlapping spatial position using semantic clustering quadrants
function computeNonOverlappingPos(relatedIds, roomCluster) {
  let ax = 250;
  let ay = 250;

  // Case A: Near primary related node
  if (relatedIds && relatedIds.length > 0) {
    const relNode = state.nodes.find(n => n.id === relatedIds[0]);
    if (relNode && relNode.human_layer && relNode.human_layer.spatial_pos) {
      ax = relNode.human_layer.spatial_pos.x ?? 250;
      ay = relNode.human_layer.spatial_pos.y ?? 250;
    }
  } 
  // Case B: Centroid of existing nodes in the same roomCluster
  else if (roomCluster) {
    const clusterNodes = state.nodes.filter(n => n.ai_layer?.room_cluster === roomCluster);
    if (clusterNodes.length > 0) {
      let sumX = 0, sumY = 0;
      clusterNodes.forEach(cn => {
        sumX += (cn.human_layer?.spatial_pos?.x ?? 250);
        sumY += (cn.human_layer?.spatial_pos?.y ?? 250);
      });
      ax = Math.round(sumX / clusterNodes.length);
      ay = Math.round(sumY / clusterNodes.length);
    } 
    // Case C: New room cluster, pick the furthest unoccupied grid quadrant
    else {
      const candidates = [
        { x: 650, y: 150 }, // top right
        { x: 150, y: 620 }, // bottom left
        { x: 650, y: 620 }, // bottom right
        { x: 400, y: 150 }, // top center-ish
        { x: 720, y: 380 }  // far right
      ];

      if (state.nodes.length === 0) {
        ax = 100;
        ay = 150;
      } else {
        let bestSlot = candidates[0];
        let maxMinDistance = -1;

        candidates.forEach(slot => {
          let minDistanceToAny = Infinity;
          state.nodes.forEach(node => {
            const dx = slot.x - node.human_layer.spatial_pos.x;
            const dy = slot.y - node.human_layer.spatial_pos.y;
            const dist = Math.sqrt(dx * dx + dy * dy);
            if (dist < minDistanceToAny) {
              minDistanceToAny = dist;
            }
          });

          if (minDistanceToAny > maxMinDistance) {
            maxMinDistance = minDistanceToAny;
            bestSlot = slot;
          }
        });

        ax = bestSlot.x;
        ay = bestSlot.y;
      }
    }
  }

  let distance = 180;
  let attempts = 0;
  
  while (attempts < 100) {
    // Attempt radial spiral placements around the calculated cluster origin
    const angle = (attempts * 45) * (Math.PI / 180);
    const candidateX = Math.round(ax + distance * Math.cos(angle));
    const candidateY = Math.round(ay + distance * Math.sin(angle));

    // Constrain within the 1000x1000 map container boundaries (with buffer)
    const clampedX = Math.max(40, Math.min(candidateX, 820));
    const clampedY = Math.max(40, Math.min(candidateY, 820));

    // Bounding-box collision checks to prevent any overlapping cards (measured footprint ~240x320)
    let collision = false;
    for (const node of state.nodes) {
      const nx = node.human_layer?.spatial_pos?.x ?? 250;
      const ny = node.human_layer?.spatial_pos?.y ?? 250;
      const dx = Math.abs(clampedX - nx);
      const dy = Math.abs(clampedY - ny);
      if (dx < 265 && dy < 340) {
        collision = true;
        break;
      }
    }

    if (!collision) {
      return { x: clampedX, y: clampedY, z: 0 };
    }

    attempts++;
    if (attempts % 8 === 0) {
      distance += 80; // expand spiral search radius
    }
  }

  // Fallback
  return { x: Math.round(ax + Math.random() * 120 - 60), y: Math.round(ay + 120), z: 0 };
}

// Live Google Gemini 2.5 Flash Gnosis Splitter API Call
async function callGeminiGnosis(rawText, existingNodes) {
  const apiKey = getEffectiveGeminiKey();
  if (!apiKey) {
    console.log('[Gemini API] No API Key saved. Using local heuristic splitter.');
    return null;
  }

  const url = getGeminiEndpoint('fast');
  
  // Create a minimal, token-efficient subset of existing nodes as context
  const nodesContext = existingNodes.map(n => ({
    id: n.id,
    summary: n.human_layer.summary,
    room_cluster: n.ai_layer.room_cluster,
    type: n.type
  }));

  const systemInstruction = `
You are the Cognitive Splitter of Exocortex. Split the user's multi-clause, multi-sentence raw thought text into atomic ideas.
Return a valid JSON array of objects strictly matching this schema:
[{
  "summary": "Clean 3-6 word Title Case title identifying the concept. Never use markdown artifacts or raw truncated snippets.",
  "raw_notes": "Exact verbatim clause or sentence parsed from user text.",
  "type": "function" | "module" | "sheet_table" | "claim" | "task",
  "room_cluster": "Logical Room name. Match existing room names if relevant, or create a clean new room name if same-topic domain.",
  "related_node_ids": ["Array of IDs from existingNodes that are STRICTORLY semantically, causally or architectural related to this clause. Do NOT link to unrelated nodes, return [] if separate topic/room."],
  "foreground_urgency": 1 | 2 | 3,
  "helper_notes": "Concise HTML representing 3 distinct sections: 💡 Core Concept, 🏛️ Architectural Fit, and ❓ Next Actionable Question to expand the plan organically."
}]
`;

  const prompt = `
=== EXISTING NODES CONTEXT ===
${JSON.stringify(nodesContext)}

=== RAW TEXT TO SPLIT ===
"${rawText}"
`;

  const attachments = (state.pending_attachments || []).slice();
  const payload = {
    contents: [{
      parts: buildGeminiPartsWithAttachments(`${systemInstruction}\n${prompt}`, attachments)
    }],
    generationConfig: {
      responseMimeType: "application/json",
      temperature: 0.2
    }
  };
  if (attachments.length) {
    state.pending_attachments = [];
    renderPendingAttachments();
  }

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-goog-api-key': apiKey.trim()
      },
      body: JSON.stringify(payload)
    });

    if (!response.ok) {
      let errMsg = `Status ${response.status}`;
      try {
        const errJson = await response.json();
        if (errJson.error && errJson.error.message) {
          errMsg = errJson.error.message;
        }
      } catch (e) {}
      showGeminiError(response.status, errMsg);
      throw new Error(`Gemini API returned status ${response.status}: ${errMsg}`);
    }

    // Clear any previous errors on successful response
    dismissGeminiError();
    updateGeminiKeyStatusUI(true);

    const data = await response.json();
    const rawJsonText = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawJsonText) throw new Error('Empty candidates response from Gemini.');

    const parsed = JSON.parse(rawJsonText);
    if (!Array.isArray(parsed)) throw new Error('Gemini response is not a JSON array.');
    return parsed;
  } catch (err) {
    console.error('[Gemini Ingest Error]', err);
    // Render the exact error on the UI
    const banner = document.getElementById('gemini_error_banner');
    if (banner && banner.style.display === 'none') {
      showGeminiError('Fetch', err.message || 'Network Timeout or CORS blocked');
    }
    return null;
  }
}

function _extractAtomicCodeAndProseBlocks(norm) {
  const blocks = [];
  let i = 0, proseStart = 0;
  const pushProse = (endIdx) => {
    if (endIdx > proseStart) {
      const slice = norm.slice(proseStart, endIdx);
      if (slice.trim()) blocks.push({ type: 'prose', text: slice, startOffset: proseStart, endOffset: endIdx });
    }
  };
  while (i < norm.length) {
    if (norm.startsWith('```', i)) {
      pushProse(i);
      const closeFence = norm.indexOf('```', i + 3);
      const endIdx = closeFence >= 0 ? closeFence + 3 : norm.length;
      blocks.push({ type: 'code', text: norm.slice(i, endIdx), startOffset: i, endOffset: endIdx });
      i = endIdx; proseStart = i;
      continue;
    }
    const atLineStart = i === 0 || norm[i - 1] === '\n';
    if (atLineStart) {
      const rest = norm.slice(i);
      const codeHeader = rest.match(/^(?:(?:export\s+)?(?:async\s+)?function\b[^\n{]*\{|class\s+[A-Za-z0-9_$]+[^\n{]*\{|(?:const|let|var)\s+[A-Za-z0-9_$]+\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z0-9_$]+)?\s*=>\s*\{|\{)/);
      if (codeHeader) {
        const braceOpenIdx = i + codeHeader[0].lastIndexOf('{');
        let depth = 0, j = braceOpenIdx, inStr = null, escaped = false;
        while (j < norm.length) {
          const ch = norm[j];
          if (escaped) { escaped = false; j++; continue; }
          if (inStr) { if (ch === '\\') escaped = true; else if (ch === inStr) inStr = null; j++; continue; }
          if (ch === '"' || ch === "'" || ch === '`') { inStr = ch; j++; continue; }
          if (ch === '{') depth++;
          else if (ch === '}') { depth--; if (depth === 0) { j++; break; } }
          j++;
        }
        if (depth === 0 && j > braceOpenIdx) {
          pushProse(i);
          blocks.push({ type: 'code', text: norm.slice(i, j), startOffset: i, endOffset: j });
          i = j; proseStart = i;
          continue;
        }
      }
    }
    i++;
  }
  pushProse(norm.length);
  return blocks;
}

function splitDeterministicIdeaUnits(rawText, opts = {}) {
  const src = String(rawText || '');
  const norm = src.replace(/\r\n/g, '\n');
  if (!norm.trim()) return [];
  const defaultRoom = opts.defaultRoom || 'Story Rules';
  const sourceRef = typeof opts.sourceRef === 'string' ? opts.sourceRef : src;
  const blocks = _extractAtomicCodeAndProseBlocks(norm);
  let currentHeading = defaultRoom;
  const items = [];
  let seqCounter = 0;

  const findRealOffsets = (needle, fallbackStart) => {
    const cleanNeedle = String(needle || '').trim();
    if (!cleanNeedle) return { startOffset: fallbackStart, endOffset: fallbackStart };
    const idx = sourceRef.indexOf(cleanNeedle.slice(0, Math.min(48, cleanNeedle.length)), Math.max(0, fallbackStart - 8));
    return idx >= 0 ? { startOffset: idx, endOffset: idx + cleanNeedle.length } : { startOffset: fallbackStart, endOffset: fallbackStart + cleanNeedle.length };
  };

  const segmentLongOrUnpunctuated = (text, baseOffset) => {
    const t = text.trim();
    const hasSentencePunct = /[.!?](?:\s|$)/.test(t);
    const hasCoupledCondition = /\b(?:if|when|unless|provided\s+that)\b[\s\S]{3,180}\b(?:then|must|shall|should|will|otherwise|except|on\s+failure|fallback)\b/i.test(t);
    if ((t.length <= 260 || (hasCoupledCondition && t.length <= 420)) && (hasSentencePunct || t.length <= 140 || hasCoupledCondition)) {
      return [{ text: t, offset: baseOffset, seqGroupId: null }];
    }
    const rawParts = hasSentencePunct
      ? (t.match(/[^.!?]+[.!?]+(?:\s+|$)|[^.!?]+$/g) || [t])
      : t.split(/\s+(?=(?:but|however|also|then|when|if|unless|whereas|while|next|finally|second|third|additionally|furthermore|instead|meanwhile|plus|and then|so that|make sure|must|never|always|should)\b)/i);

    // Merge coupled [condition + consequence + exception] clauses before H-Net boundary splitting
    const coupledParts = [];
    for (let idx = 0; idx < rawParts.length; idx++) {
      let cur = String(rawParts[idx] || '').trim();
      if (!cur) continue;
      while (idx + 1 < rawParts.length) {
        const nxt = String(rawParts[idx + 1] || '').trim();
        if (!nxt) { idx++; continue; }
        const curIsCondition = /^(?:if|when|unless|provided\s+that|whenever)\b/i.test(cur) || /\b(?:if|when|unless)\s+[^.!?]{2,80}$/i.test(cur);
        const nxtIsConsequenceOrException = /^(?:then|otherwise|except|else|on\s+failure|fallback|in\s+that\s+case|unless)\b/i.test(nxt);
        if ((curIsCondition || nxtIsConsequenceOrException) && (cur.length + nxt.length) <= 420) {
          cur = `${cur} ${nxt}`.trim();
          idx++;
        } else {
          break;
        }
      }
      coupledParts.push(cur);
    }

    const tokenSet = (s) => new Set(String(s || '').toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length >= 4));
    const jaccard = (a, b) => {
      const sA = tokenSet(a), sB = tokenSet(b);
      if (!sA.size || !sB.size) return 0;
      let inter = 0;
      sA.forEach(w => { if (sB.has(w)) inter++; });
      return inter / (sA.size + sB.size - inter);
    };

    const out = [];
    let buf = '', localCursor = baseOffset;
    let activeSeqGroupId = null;
    const flush = (seqId) => {
      const piece = buf.trim();
      if (piece.length > 3) {
        const idx = sourceRef.indexOf(piece.slice(0, 32), Math.max(0, localCursor - 8));
        const off = idx >= 0 ? idx : localCursor;
        out.push({ text: piece, offset: off, seqGroupId: seqId || null });
        localCursor = off + piece.length;
      }
      buf = '';
    };

    coupledParts.forEach((p, pIdx) => {
      if (!p) return;
      if (p.length > 320 && !hasSentencePunct) {
        flush(activeSeqGroupId);
        let wBuf = '';
        p.split(/\s+/).forEach(w => {
          if ((wBuf + ' ' + w).trim().length > 200 && wBuf.trim().length > 60) {
            if (!activeSeqGroupId) activeSeqGroupId = `seq-${++seqCounter}`;
            buf = wBuf; flush(activeSeqGroupId); wBuf = '';
          }
          wBuf = (wBuf ? wBuf + ' ' : '') + w;
        });
        buf = wBuf; flush(activeSeqGroupId);
        activeSeqGroupId = null;
        return;
      }
      const prev = buf.trim();
      const hasCausalLink = /^(?:then|next|finally|therefore|so\s+that|afterwards)\b/i.test(p);
      const cohesion = prev ? jaccard(prev, p) : 1;
      if (prev && ((prev.length + p.length + 1) > 260 && prev.length > 45 || (cohesion < 0.18 && !hasCausalLink && prev.length > 35))) {
        const nextSeqId = (hasCausalLink || cohesion >= 0.18) ? (activeSeqGroupId || `seq-${++seqCounter}`) : null;
        flush(nextSeqId);
        activeSeqGroupId = hasCausalLink ? (nextSeqId || `seq-${++seqCounter}`) : null;
      }
      buf = (buf ? buf + ' ' : '') + p;
    });
    flush(activeSeqGroupId);
    return out.length ? out : [{ text: t, offset: baseOffset, seqGroupId: null }];
  };

  blocks.forEach(blk => {
    if (blk.type === 'code') {
      const trimmedCode = blk.text.trim();
      if (!trimmedCode) return;
      const offs = findRealOffsets(trimmedCode, blk.startOffset);
      items.push({ id: `story-item-${items.length + 1}-${Math.random().toString(36).substring(2, 6)}`, title: synthesizeIdeaTitle(trimmedCode), raw_text: trimmedCode, body: trimmedCode, room_cluster: currentHeading, kind: 'function', startOffset: offs.startOffset, endOffset: offs.endOffset, seqGroupId: null, seqIndex: 0, contradicts_ids: [], conflict_reason: null });
      return;
    }
    const lines = blk.text.replace(/\s+(?=(?:Rule\s+\d+\b|\d{1,2}[.)]\s+))/gi, '\n').trim().split(/\n+/).map(l => l.trim()).filter(Boolean);
    let proseCursor = blk.startOffset;
    lines.forEach(line => {
      const isGoalLine = /^(?:#{1,6}\s*)?(?:major\s+goal|sub-?goal|goal|objective|milestone)\b\s*[:\-]?/i.test(line);
      const headingMatch = line.match(/^#{1,6}\s+(.+)$/);
      if (headingMatch && !isGoalLine && line.length < 75 && !/:/.test(line)) { currentHeading = headingMatch[1].trim().slice(0, 48); return; }
      const secNumMatch = line.match(/^(\d{1,2}\.\s+[A-Z0-9][A-Za-z0-9 &\/\-().,]{2,60})$/);
      if (secNumMatch && !isGoalLine && line.length < 70) { currentHeading = secNumMatch[1].trim().slice(0, 48); return; }
      const cleanLine = line.replace(/^(?:[-*•]+|\d+[.)])\s+/, '').trim();
      if (cleanLine.length <= 3) return;
      const lineOffs = findRealOffsets(cleanLine, proseCursor);
      proseCursor = lineOffs.endOffset;
      segmentLongOrUnpunctuated(cleanLine, lineOffs.startOffset).forEach((seg, sIdx) => {
        const segText = seg.text;
        const segOffs = findRealOffsets(segText, seg.offset);
        const segNoHash = segText.replace(/^#{1,6}\s*/, '').trim();
        const isGoalSeg = /^(?:major\s+goal|sub-?goal|goal|objective|milestone)\b\s*[:\-]?/i.test(segNoHash);
        const ruleLabelMatch = !isGoalSeg
          ? segText.match(/^(Rule\s+\d+(?:\s*\([^)]+\))?|Constraint\s+\d+|Step\s+\d+|[A-Z][A-Za-z0-9 &\/\-()'"_]{2,48}):\s*([\s\S]+)$/i)
          : null;
        const title = isGoalSeg
          ? synthesizeIdeaTitle(segNoHash)
          : (ruleLabelMatch ? ruleLabelMatch[1].trim() : synthesizeIdeaTitle(segText));
        const body = isGoalSeg
          ? segNoHash.replace(/^(?:major\s+goal|sub-?goal|goal|objective|milestone)\b\s*[:\-]?\s*/i, '').trim() || segNoHash
          : (ruleLabelMatch ? ruleLabelMatch[2].trim() : segText);
        const kind = isGoalSeg
          ? 'goal'
          : (/\b(?:analogy|metaphor|like\s+a|as\s+if|similar\s+to|imagine\s+a|think\s+of\s+it\s+as|scenario\s*:)\b/i.test(segText)
            ? 'analogy'
            : (/\b(?:must|never|always|wait|stop|wipe|retry|delay|every|cannot|only|invariant|constraint)\b/i.test(segText)
              ? 'rule'
              : (/^(?:constraint|invariant|limit)/i.test(title) ? 'constraint' : 'note')));
        const spaceNodeType = isCodeLine(segText)
          ? 'code_ref'
          : (kind === 'analogy'
            ? 'analogy'
            : (/\b(?:WO-[A-Z0-9._-]+|ISSUE-\d+|JIRA-\d+|TICKET-\d+|TRACKER:|#\d{2,})\b/i.test(segText)
              ? 'tracker_ref'
              : (/^(?:input|inputs|ingest|accepts|receives)\b\s*[:\-]?/i.test(segNoHash)
                ? 'input'
                : (/^(?:output|outputs|emits|returns|produces)\b\s*[:\-]?/i.test(segNoHash)
                  ? 'output'
                  : ((kind === 'rule' || kind === 'constraint') ? 'rule' : 'idea')))));
        items.push({ id: `story-item-${items.length + 1}-${Math.random().toString(36).substring(2, 6)}`, title, raw_text: segText, body, room_cluster: currentHeading, kind, space_node_type: spaceNodeType, is_goal: isGoalSeg, startOffset: segOffs.startOffset, endOffset: segOffs.endOffset, seqGroupId: seg.seqGroupId, seqIndex: seg.seqGroupId ? sIdx : 0, contradicts_ids: [], conflict_reason: null });
      });
    });
  });

  if (!items.length && norm.trim().length > 0) {
    const fb = norm.trim();
    const offs = findRealOffsets(fb, 0);
    const spaceNodeType = /\b(?:analogy|metaphor|like\s+a|as\s+if|similar\s+to|imagine\s+a|scenario\s*:)\b/i.test(fb) ? 'analogy' : 'idea';
    items.push({ id: `story-item-1-${Math.random().toString(36).substring(2, 6)}`, title: synthesizeIdeaTitle(fb), raw_text: fb, body: fb, room_cluster: defaultRoom, kind: spaceNodeType === 'analogy' ? 'analogy' : 'note', space_node_type: spaceNodeType, startOffset: offs.startOffset, endOffset: offs.endOffset, seqGroupId: null, seqIndex: 0, contradicts_ids: [], conflict_reason: null });
  }
  return items;
}

function isCodeLine(text) {
  const s = String(text || '').trim();
  return /^```/.test(s) || /\b(?:function|const|let|var|class|def|theorem|structure|import|export)\s+[A-Za-z0-9_]+/.test(s) || /[A-Za-z0-9_/-]+\.(?:js|ts|gs|py|lean|json|html|css)(?::\d+)?\b/.test(s);
}

function splitStoryIntoRuleItems(rawText, defaultRoom = 'Story Rules') {
  return splitDeterministicIdeaUnits(rawText, { defaultRoom });
}

function detectStoryBatchContradictions(items = [], existingNodes = []) {
  const list = Array.isArray(items) ? items : [];
  if (!list.length) return list;

  const checkPair = (aText, bText) => {
    const a = String(aText || '').toLowerCase();
    const b = String(bText || '').toLowerCase();

    const aWait = /\b(wait|short pause|pause|debounce|delay|not spam|avoid spam)\b/.test(a);
    const bWait = /\b(wait|short pause|pause|debounce|delay|not spam|avoid spam)\b/.test(b);
    const aImmediate = /\b(every single keystroke|every keystroke|zero delay|immediately|instant(?:ly)?|no delay)\b/.test(a);
    const bImmediate = /\b(every single keystroke|every keystroke|zero delay|immediately|instant(?:ly)?|no delay)\b/.test(b);
    if ((aWait && bImmediate) || (bWait && aImmediate)) {
      return 'Timing conflict: one rule waits/pauses before saving while the other saves immediately on every keystroke with zero delay.';
    }

    const aSafeStop = /\b(stop automatic retries|stop retrying|stop retries|fails twice|keep.*text safe|preserve|do not wipe|never delete)\b/.test(a);
    const bSafeStop = /\b(stop automatic retries|stop retrying|stop retries|fails twice|keep.*text safe|preserve|do not wipe|never delete)\b/.test(b);
    const aWipeLoop = /\b(wipe unsaved|wipe edits|delete unsaved|clear unsaved|retry forever|tight loop|infinite retries|never stop retrying)\b/.test(a);
    const bWipeLoop = /\b(wipe unsaved|wipe edits|delete unsaved|clear unsaved|retry forever|tight loop|infinite retries|never stop retrying)\b/.test(b);
    if ((aSafeStop && bWipeLoop) || (bSafeStop && aWipeLoop)) {
      return 'Failure-handling conflict: one rule stops retries and keeps user text safe, while the other wipes unsaved edits and retries forever.';
    }

    const stopWords = new Set(['should','would','could','before','after','their','there','every','single','while','which','where','when','with','from','into','that','this','rule','matches','contradiction']);
    const tokensOf = (s) => new Set(s.split(/[^a-z0-9]+/).filter(w => w.length >= 4 && !stopWords.has(w)));
    const tA = tokensOf(a), tB = tokensOf(b);
    let shared = 0;
    tA.forEach(w => { if (tB.has(w)) shared++; });
    if (shared >= 2) {
      const aNeg = /\b(never|stop|do not|don't|cannot|can't|avoid|no)\b/.test(a);
      const bNeg = /\b(never|stop|do not|don't|cannot|can't|avoid|no)\b/.test(b);
      const aAlways = /\b(always|must|forever|every|immediately)\b/.test(a);
      const bAlways = /\b(always|must|forever|every|immediately)\b/.test(b);
      if ((aNeg && bAlways && !bNeg) || (bNeg && aAlways && !aNeg)) {
        return 'Direct rule conflict: both rules govern the same behavior with opposite constraints (always/must vs stop/never).';
      }
    }
    return null;
  };

  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const reason = checkPair(list[i].raw_text, list[j].raw_text);
      if (reason) {
        list[i].kind = 'conflict';
        list[j].kind = 'conflict';
        if (!list[i].contradicts_ids.includes(list[j].id)) list[i].contradicts_ids.push(list[j].id);
        if (!list[j].contradicts_ids.includes(list[i].id)) list[j].contradicts_ids.push(list[i].id);
        const msgA = `Contradicts "${list[j].title}": ${reason}`;
        const msgB = `Contradicts "${list[i].title}": ${reason}`;
        list[i].conflict_reason = list[i].conflict_reason ? `${list[i].conflict_reason} | ${msgA}` : msgA;
        list[j].conflict_reason = list[j].conflict_reason ? `${list[j].conflict_reason} | ${msgB}` : msgB;
      }
    }
  }

  (Array.isArray(existingNodes) ? existingNodes : []).forEach(ex => {
    if (!ex || ex.node_type === 'raw_anchor') return;
    const exText = `${ex.title || ex.human_layer?.summary || ''} ${ex.contents || ex.human_layer?.raw_notes || ''}`;
    list.forEach(item => {
      const reason = checkPair(item.raw_text, exText);
      if (reason) {
        item.kind = 'conflict';
        if (!item.contradicts_ids.includes(ex.id)) item.contradicts_ids.push(ex.id);
        const msg = `Contradicts existing "${humanizeSymbolName(ex.title || ex.human_layer?.summary || ex.id)}": ${reason}`;
        item.conflict_reason = item.conflict_reason ? `${item.conflict_reason} | ${msg}` : msg;
      }
    });
  });

  return list;
}

// Fallback Heuristic Keyword Matcher Splitting
function heuristicGnosisSplit(rawText, existingNodes) {
  const units = splitStructuredSpecIntoUnits(rawText);
  if (units.length === 0) return [];

  return units.map((unit, idx) => {
    const clause = unit.body;
    let inferredType = "task";
    if (/function\s+\w+\(|\bconst\s+\w+\s*=|return\b/i.test(clause) && clause.length < 400) {
      inferredType = "function";
    } else if (/sheet|table|schema|Active_Drivers|Firebase/i.test(clause)) {
      inferredType = "sheet_table";
    } else if (/must|should|bypass|rule|policy|invariant|constitution|constraint/i.test(clause)) {
      inferredType = "claim";
    }

    let bestMatchId = null;
    let maxIntersection = 0;
    const clauseWords = clause.toLowerCase().split(/\s+/).filter(w => w.length > 4);

    existingNodes.forEach(node => {
      if (!node || !node.human_layer) return;
      const searchSpace = `${node.human_layer.summary} ${String(node.human_layer.raw_notes || '').slice(0, 400)}`.toLowerCase();
      let matches = 0;
      clauseWords.forEach(word => {
        if (searchSpace.includes(word)) matches++;
      });
      if (matches > maxIntersection && matches >= 2) {
        maxIntersection = matches;
        bestMatchId = node.id;
      }
    });

    const relatedIds = bestMatchId ? [bestMatchId] : [];
    const matchingNode = existingNodes.find(n => n.id === relatedIds[0]);

    const summaryText = unit.title || synthesizeIdeaTitle(clause);
    const helperNotes = generateAmplifiedNotes(clause, matchingNode || null, inferredType);
    const startOffset = typeof unit.startOffset === 'number' ? unit.startOffset : null;
    const endOffset = typeof unit.endOffset === 'number' ? unit.endOffset : null;
    const roomCluster = (unit.room_cluster && unit.room_cluster !== 'General Specs')
      ? unit.room_cluster
      : (matchingNode ? matchingNode.ai_layer.room_cluster : "Unclustered Thoughts");

    return {
      summary: summaryText,
      raw_notes: clause,
      type: inferredType,
      room_cluster: roomCluster,
      related_node_ids: relatedIds,
      foreground_urgency: inferredType === 'claim' ? 2 : 1,
      helper_notes: helperNotes,
      docMemoryRef: {
        docId: 'vent-doc',
        sectionId: `sec-span-${startOffset !== null ? startOffset : idx}`,
        sectionTitle: `${roomCluster} · ${summaryText}`,
        startOffset,
        endOffset,
        pointerLabel: startOffset !== null ? `📄 §${startOffset}-${endOffset}` : `📄 ${summaryText.slice(0, 18)}`
      }
    };
  });
}


// Split multi-sentence/multi-clause thoughts on trigger (timer/blur/button)
async function triggerThoughtBoundarySplit(source) {
  const txtArea = document.getElementById('raw_input');
  if (!txtArea) return;
  const rawText = txtArea.value.trim();
  if (!rawText) return;
  if (state.explain_mode) {
    txtArea.value = '';
    await runGraphExplainer(rawText);
    return;
  }

  if (state.is_splitting) return;
  state.is_splitting = true;
  const btn = document.getElementById('btn_sim_blur');
  const originalText = btn ? btn.textContent : '';
  if (btn) btn.textContent = '⏳ Analyzing...';

  clearTimeout(state.typingTimer);
  const projectNodes = getProjectNodes();
  const anchorNode = rawText.length > 60 ? persistRawAnchor(rawText, 'human_zone_input') : null;

  // Rule 2: Deterministic structural split only (never call LLM on split)
  const splitItems = heuristicGnosisSplit(rawText, projectNodes);
  const anchor = projectNodes.find(n => n.id === state.active_focus);

  splitItems.forEach((item) => {
    const id = 'thought-' + Math.random().toString(36).substring(2, 9);
    const validRelatedIds = (item.related_node_ids || [])
      .map(rid => String(rid).trim())
      .filter(rid => projectNodes.some(n => n.id === rid) && !isDisjointLocked(id, rid));

    const parentId = (anchor ? anchor.id : null) || validRelatedIds[0] || (anchorNode ? anchorNode.id : null);

    const newNode = {
      id,
      node_id: id,
      project_id: state.active_project_id,
      node_type: item.type === 'function' ? 'code_unit' : 'task',
      raw_parent_id: parentId,
      type: item.type || "task",
      human_layer: {
        summary: item.summary,
        raw_notes: item.raw_notes,
        spatial_pos: { x: 300, y: 350, z: 0 },
        manual_override_lock: false
      },
      ai_layer: {
        room_cluster: item.room_cluster || (anchor ? anchor.ai_layer.room_cluster : "Autonomous Thoughts"),
        source_pointer: `AutoIngest:${source}`,
        status: "healthy",
        foreground_urgency: item.foreground_urgency || 1,
        helper_notes: item.helper_notes || '',
        edges: validRelatedIds
      },
      docMemoryRef: item.docMemoryRef ? {
        ...item.docMemoryRef,
        docId: anchorNode ? anchorNode.id : `ingest-${source}`
      } : null
    };
    ensureV32NodeFields(newNode);
    touchNodeSyncMeta(newNode, 'ai_gnosis_split');
    state.staging_nodes.push(newNode);
  });

  detectConflictClusters();
  txtArea.value = '';
  state.is_splitting = false;
  if (btn) btn.textContent = originalText;
  syncState();
  renderAll();
}

function sanitizeAiChatText(text) {
  const raw = String(text || '');
  const jargon = typeof getJargonLevel === 'function' ? getJargonLevel() : 'plain_english';
  if (jargon === 'tech_talk' || state.show_code_in_chat === true) return raw;
  let cleaned = raw
    .replace(/```[\s\S]*?```/g, '[Code tucked in drawer]')
    .replace(/(?:^|\n)\s*(?:async\s+)?function\s+[a-zA-Z_$][\w$]*\s*\([^)]*\)\s*\{[\s\S]*?\n\}/g, '\n[Code tucked in drawer]')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (jargon === 'plain_english' && typeof plainEnglishifyText === 'function') {
    cleaned = plainEnglishifyText(cleaned);
  }
  return cleaned;
}

function detectAndSplitPastedCode(rawText, opts = {}) {
  const text = String(rawText || '').trim();
  if (!text) return { handled: false };
  const fnMatches = text.match(/(?:^|\n)\s*(?:async\s+)?function\s+[a-zA-Z_$][\w$]*|(?:^|\n)\s*(?:const|let|var)\s+[a-zA-Z_$][\w$]*\s*=\s*(?:async\s*)?\([^)]*\)\s*=>|(?:^|\n)\s*def\s+[a-zA-Z_][\w]*\s*\(/g) || [];
  const lines = text.split(/\r?\n/);
  const hasCodeSyntax = /(?:^|\n)\s*(?:function\s+|const\s+|let\s+|var\s+|def\s+|class\s+|import\s+|export\s+|return\s+)/.test(text);
  const isCode = fnMatches.length >= 2 || (lines.length >= 30 && hasCodeSyntax);
  if (!isCode) return { handled: false };

  if (typeof parseAutoPitcherText === 'function') {
    const items = parseAutoPitcherText(text);
    if (Array.isArray(items) && items.length > 0) {
      if (opts.stageForApproval) {
        const anchorNode = persistRawAnchor(text, 'human_zone_input');
        const batchId = 'batch-' + Math.random().toString(36).substring(2, 8);
        const focusNode = getActiveFocusNode();
        const batch = [];
        items.forEach((item, idx) => {
          const id = 'staged-' + Math.random().toString(36).substring(2, 9);
          const stagedNode = {
            id, node_id: id, project_id: state.active_project_id, node_type: 'code_unit',
            raw_parent_id: (focusNode ? focusNode.id : null) || (anchorNode ? anchorNode.id : null),
            type: 'function',
            human_layer: { summary: item.summary || `Code Unit ${idx + 1}`, raw_notes: item.raw_notes || item.code_snippet || '', spatial_pos: { x: 300, y: 350, z: 0 }, manual_override_lock: false },
            ai_layer: { room_cluster: item.room_cluster || 'Code Units', source_pointer: `CodeSplit:${batchId}`, status: 'healthy', foreground_urgency: 2, helper_notes: item.helper_notes || '', code_snippet: item.code_snippet || '', edges: [] }
          };
          ensureV32NodeFields(stagedNode);
          stagedNode.topology.relatedness_scores = {};
          stagedNode.topology.connector_relatedness = {};
          touchNodeSyncMeta(stagedNode, 'human_zone_input');
          state.staging_nodes.push(stagedNode);
          batch.push({ batchId, index: idx + 1, stagedId: id, summary: stagedNode.human_layer.summary, raw_notes: stagedNode.human_layer.raw_notes, type: 'function', room_cluster: stagedNode.ai_layer.room_cluster, status: 'pending' });
        });
        state.active_split_batch = batch;
        const thread = getActiveZoneChatThread(focusNode);
        thread.push({ role: 'user', text, images: [], files: [] });
        thread.push({ role: 'ai', text: `Split pasted code into ${batch.length} card(s). Approve or decline each below:`, split_batch: batch, batch_id: batchId, pseudocode: '', staged_fix: '' });
        syncState();
        renderAll();
        return { handled: true, staged: true, count: items.length, message: `Split into ${items.length} card(s) for approval.` };
      }
      if (typeof ingestParsedAutoPitcherItems === 'function') {
        ingestParsedAutoPitcherItems(items, state.active_project_id);
        const rooms = new Set(items.map(i => i.room_cluster || 'General'));
        return { handled: true, count: items.length, rooms: rooms.size, message: `Split into ${items.length} function card(s) across ${rooms.size} room(s).` };
      }
    }
  }
  return { handled: false };
}

function persistRawAnchor(rawText, originSource = 'human_zone_input') {
  if (detectAndSplitPastedCode(rawText).handled) return null;
  const hash = sha256Sync(rawText);
  const existing = getProjectNodes().find(n => n.node_type === 'raw_anchor' && n.raw_immutable && n.raw_immutable.content_hash === hash);
  if (existing) return existing;
  const id = 'anchor-' + Math.random().toString(36).substring(2, 9);
  const anchorNode = {
    id, node_id: id, project_id: state.active_project_id, node_type: 'raw_anchor', raw_parent_id: null, type: 'note', room_cluster: 'Raw Anchors',
    human_layer: { summary: synthesizeIdeaTitle(rawText), raw_notes: rawText, spatial_pos: computeNonOverlappingPos([], 'Raw Anchors'), manual_override_lock: false },
    ai_layer: { room_cluster: 'Raw Anchors', source_pointer: `Vent:${originSource}`, status: 'healthy', foreground_urgency: 1, helper_notes: `Immutable raw_anchor (${hash.slice(0, 12)})`, edges: [] },
    raw_immutable: { source_artifact: originSource, content_hash: hash }
  };
  ensureV32NodeFields(anchorNode);
  touchNodeSyncMeta(anchorNode, originSource);
  state.nodes.push(anchorNode);
  return anchorNode;
}

function computeTokenCosineSimilarity(textA, textB) {
  const tokenize = (s) => String(s || '').toLowerCase().split(/[^a-z0-9_]+/).filter(w => w.length >= 3);
  const aTokens = tokenize(textA);
  const bTokens = tokenize(textB);
  if (aTokens.length < 2 || bTokens.length < 2) return 0;
  const freqA = new Map();
  const freqB = new Map();
  aTokens.forEach(t => freqA.set(t, (freqA.get(t) || 0) + 1));
  bTokens.forEach(t => freqB.set(t, (freqB.get(t) || 0) + 1));
  let dot = 0, magA = 0, magB = 0;
  freqA.forEach((v, k) => {
    magA += v * v;
    if (freqB.has(k)) dot += v * freqB.get(k);
  });
  freqB.forEach(v => { magB += v * v; });
  if (!magA || !magB) return 0;
  return dot / (Math.sqrt(magA) * Math.sqrt(magB));
}

function lookupExistingAnsweredNode(queryText, projectNodes = getProjectNodes()) {
  const q = String(queryText || '').trim();
  if (q.length < 10) return null;
  const isQuestionOrRule = /\?$/.test(q) || /^(what|how|why|when|where|which|should|does|can|is|are)\b/i.test(q) || q.split(/\s+/).length >= 4;
  if (!isQuestionOrRule) return null;
  let best = null;
  let bestScore = 0;
  for (const n of (projectNodes || [])) {
    if (!n || n.node_type === 'raw_anchor' || n.node_type === 'archived') continue;
    const isResolvedOrApproved = Boolean(
      n.resolved === true ||
      n.question_answered === true ||
      /^pass$/i.test(n.verify_emotion?.status || '') ||
      (n.cognitive?.human_intent_notes || []).length > 0 ||
      (n.human_notes || '').trim().length > 12
    );
    if (!isResolvedOrApproved) continue;
    const hay = [
      n.human_layer?.summary || '',
      n.human_notes || '',
      (n.cognitive?.human_intent_notes || []).join(' '),
      n.tri_modal?.ai_logic || n.ai_explanation || '',
      n.human_layer?.raw_notes || ''
    ].join(' ');
    const score = computeTokenCosineSimilarity(q, hay);
    if (score >= 0.56 && score > bestScore) {
      bestScore = score;
      best = n;
    }
  }
  return best ? { node: best, score: Number(bestScore.toFixed(2)) } : null;
}

function forceSpawnBypassDedup(encodedText) {
  const rawText = decodeURIComponent(String(encodedText || ''));
  if (!rawText.trim()) return;
  deterministicSplitNodes(rawText, { forceNewNode: true });
}

function dedupLookup(clauseText, projectNodes) {
  const words = String(clauseText || '').toLowerCase().split(/\W+/).filter(w => w.length > 4);
  if (words.length < 2) return null;
  let best = null, bestScore = 0;
  for (const n of projectNodes) {
    if (n.node_type === 'raw_anchor') continue;
    const hay = `${n.human_layer?.summary || ''} ${n.human_layer?.raw_notes || ''} ${n.human_notes || ''}`.toLowerCase();
    let hits = 0;
    words.forEach(w => { if (hay.includes(w)) hits++; });
    const ratio = hits / words.length;
    if (ratio >= 0.65 && hits >= 3 && ratio > bestScore) { bestScore = ratio; best = n; }
  }
  return best;
}

function isDisjointLocked(idA, idB) {
  const a = state.nodes.find(n => n.id === idA), b = state.nodes.find(n => n.id === idB);
  return ((a && a.topology && a.topology.disjoint_locks) || []).includes(idB) || ((b && b.topology && b.topology.disjoint_locks) || []).includes(idA);
}

function detectConflictClusters() {
  const byParent = {};
  (state.staging_nodes || []).forEach(s => {
    if (!s.raw_parent_id) return;
    if (!byParent[s.raw_parent_id]) byParent[s.raw_parent_id] = [];
    byParent[s.raw_parent_id].push(s);
  });
  state.merged_spec_clusters = Object.keys(byParent)
    .filter(pid => byParent[pid].length >= 3)
    .map(pid => ({
      cluster_id: 'cluster-' + pid,
      parent_id: pid,
      child_ids: byParent[pid].map(c => c.id),
      rule_summary: byParent[pid].map(c => c.human_layer.raw_notes).join(' | ')
    }));
}

async function triggerGnosisSplit() {
  const rawInput = document.getElementById('raw_input').value.trim();
  if (!rawInput) return alert('Please enter some raw input first.');
  if (state.explain_mode) {
    await runGraphExplainer(rawInput);
    document.getElementById('raw_input').value = '';
    return;
  }
  if (state.is_splitting) return;
  state.is_splitting = true;

  const splitBtn = document.getElementById('btn_split');
  const originalText = splitBtn ? splitBtn.textContent : '';
  if (splitBtn) splitBtn.textContent = '⏳ Splitting...';

  const rawText = rawInput;
  document.getElementById('raw_input').value = '';
  localStorage.setItem('penny_brain_dump', '');
  state.is_splitting = false;
  if (splitBtn) splitBtn.textContent = originalText;

  const codeSplit = detectAndSplitPastedCode(rawText);
  if (codeSplit.handled) {
    const pinned = getActiveFocusNode() || getProjectNodes()[0];
    if (pinned) {
      if (!Array.isArray(pinned.chat_history)) pinned.chat_history = [];
      pinned.chat_history.push({ role: 'ai', text: codeSplit.message, pseudocode: '', staged_fix: '' });
    } else {
      state.zone_global_chat.push({ role: 'ai', text: codeSplit.message, pseudocode: '', staged_fix: '' });
    }
    syncState();
    renderAll();
    return;
  }

  deterministicSplitNodes(rawText);
}

// Inject Mock Split for Acceptance Test
function injectMockSplit() {
  const id = 'mock-' + Math.random().toString(36).substring(2, 9);
  const staged = {
    id: id,
    raw_parent_id: state.active_focus,
    type: "claim",
    human_layer: {
      summary: "Mock Gnosis Split Node",
      raw_notes: "This is a mock split injected for testing the staging workflow.",
      spatial_pos: { x: 300, y: 350, z: 0 },
      manual_override_lock: false
    },
    ai_layer: {
      room_cluster: "Acceptance Test Room",
      source_pointer: "AcceptanceTest:lines",
      status: "healthy",
      foreground_urgency: 2,
      helper_notes: "Auto-injected test claim.",
      edges: state.active_focus ? [state.active_focus] : []
    }
  };

  state.staging_nodes.push(staged);
  renderAll();
}

function splitLongNodeIntoKnowledgeCards(nodeId, opts = {}) {
  const parent = state.nodes.find(n => n.id === nodeId);
  if (!parent) return [];
  ensureV32NodeFields(parent);
  if (parent.manual_split_lock && !opts.explicitManual) {
    return [];
  }
  if (opts.explicitManual) {
    parent.manual_split_lock = false;
  }

  if (parent.id && parent.id.startsWith('knode-') && parent.raw_parent_id) {
    const rootNode = state.nodes.find(n => n.id === parent.raw_parent_id);
    if (rootNode) return splitLongNodeIntoKnowledgeCards(rootNode.id, opts);
  }

  const candidateFullText = String(
    parent.raw_full_text ||
    ((parent.human_layer && parent.human_layer.raw_notes && parent.human_layer.raw_notes.length > 450) ? parent.human_layer.raw_notes : '') ||
    ((parent.cognitive && parent.cognitive.intent_narrative && parent.cognitive.intent_narrative.length > 450) ? parent.cognitive.intent_narrative : '') ||
    (parent.human_layer && parent.human_layer.raw_notes) ||
    parent.ai_explanation ||
    parent.human_notes ||
    ''
  ).trim();

  const units = splitStructuredSpecIntoUnits(candidateFullText);
  if (units.length <= 1) {
    if (!opts.silent) alert('This card is already a single focused concept.');
    return [];
  }

  parent.raw_full_text = candidateFullText;

  const oldChildIds = new Set(
    state.nodes
      .filter(n => n && n.raw_parent_id === parent.id && String(n.id || '').startsWith('knode-'))
      .map(n => n.id)
  );
  if (oldChildIds.size > 0) {
    state.nodes = state.nodes.filter(n => !oldChildIds.has(n.id));
    if (Array.isArray(parent.ai_layer?.edges)) {
      parent.ai_layer.edges = parent.ai_layer.edges.filter(eid => !oldChildIds.has(eid));
    }
    if (Array.isArray(parent.topology?.outputs_to)) {
      parent.topology.outputs_to = parent.topology.outputs_to.filter(eid => !oldChildIds.has(eid));
    }
  }

  const prevSnapshot = opts.silent ? null : JSON.parse(JSON.stringify({ id: parent.id, summary: parent.human_layer?.summary }));
  const docId = (parent.docMemoryRef && parent.docMemoryRef.docId) || `doc-${parent.id}`;
  const created = [];
  let prevNode = parent;

  units.slice(0, 120).forEach((u, idx) => {
    const cid = `knode-${parent.id.slice(-6)}-${idx + 1}-${Math.random().toString(36).substring(2, 6)}`;
    const isInvariantOrBlocker = /must|invariant|critical|blocker|security|conflict|fail|cannot|never|strict/i.test(u.body);
    const isTaskOrRule = /should|rule|constraint|constitution|require|verify|implement/i.test(u.body);
    const child = {
      id: cid,
      node_id: cid,
      project_id: parent.project_id || state.active_project_id,
      node_type: 'note',
      raw_parent_id: parent.id,
      type: (isInvariantOrBlocker || isTaskOrRule) ? 'claim' : 'task',
      room_cluster: u.room_cluster || parent.ai_layer.room_cluster || 'Specs & Notes',
      question: u.question || '',
      ai_explanation: u.body,
      human_notes: '',
      urgencyKind: isInvariantOrBlocker ? 'blocker' : 'preference',
      human_layer: {
        summary: u.title,
        raw_notes: u.body,
        spatial_pos: { x: 300 + (idx % 5) * 260, y: 260 + Math.floor(idx / 5) * 190, z: 0 },
        manual_override_lock: false
      },
      ai_layer: {
        room_cluster: u.room_cluster || parent.ai_layer.room_cluster || 'Specs & Notes',
        source_pointer: `${docId}:${u.startOffset}-${u.endOffset}`,
        status: 'healthy',
        foreground_urgency: isInvariantOrBlocker ? 3 : (isTaskOrRule ? 2 : 1),
        helper_notes: `Split from "${synthesizeIdeaTitle(candidateFullText.slice(0, 120))}" (${u.room_cluster})`,
        edges: prevNode && prevNode.id !== parent.id ? [parent.id, prevNode.id] : [parent.id]
      },
      docMemoryRef: {
        docId,
        sectionId: `sec-${cid}`,
        sectionTitle: `${u.room_cluster} · ${u.title}`,
        startOffset: u.startOffset,
        endOffset: u.endOffset,
        pointerLabel: `📄 §${u.startOffset}-${u.endOffset}`
      }
    };
    ensureV32NodeFields(child);
    computeLiveUrgency(child);
    if (!parent.ai_layer.edges.includes(cid)) parent.ai_layer.edges.push(cid);
    if (prevNode && prevNode.id !== parent.id && !prevNode.ai_layer.edges.includes(cid)) {
      prevNode.ai_layer.edges.push(cid);
    }
    state.nodes.push(child);
    created.push(child);
    prevNode = child;
  });

  parent.human_layer.summary = `${synthesizeIdeaTitle(candidateFullText.slice(0, 120))} (Root · ${created.length} Cards)`;
  parent.human_layer.raw_notes = `Split into ${created.length} readable Knowledge Cards across ${new Set(created.map(c => c.ai_layer.room_cluster)).size} rooms.`;
  parent.ai_explanation = parent.human_layer.raw_notes;
  if (parent.cognitive) {
    parent.cognitive.title = parent.human_layer.summary;
    parent.cognitive.ai_understanding = parent.human_layer.raw_notes;
  }
  touchNodeSyncMeta(parent, 'human_zone_input', {
    action: 'update',
    summary: `Unpacked into ${created.length} Knowledge Cards`,
    prevSnapshot
  });
  if (!opts.batch) {
    indexDocumentMemorySections(state.nodes);
    stepWebAiLayout('thought_ingested', { skipRender: true });
    syncState({ replaceProject: true });
    renderAll();
  }
  return created;
}

function refreshAndResplitProjectNodes(targetNodeId = null) {
  if (targetNodeId) {
    const created = splitLongNodeIntoKnowledgeCards(targetNodeId, { resplit: true, explicitManual: true, silent: false });
    if (created.length && state.activeFocusNodeId && !state.nodes.some(n => n.id === state.activeFocusNodeId)) {
      setActiveFocusNode(created[0].id);
    }
    return created;
  }

  const projNodes = getProjectNodes();
  const candidates = projNodes.filter(n => {
    if (!n || (n.id && n.id.startsWith('knode-'))) return false;
    const rawLen = String((n.human_layer && n.human_layer.raw_notes) || '').length;
    const narrLen = String((n.cognitive && n.cognitive.intent_narrative) || '').length;
    const hasSavedFull = Boolean(n.raw_full_text && n.raw_full_text.length > 450);
    return hasSavedFull || rawLen > 450 || narrLen > 450 || n.node_type === 'merged_spec';
  });

  let splitRootCount = 0;
  let totalCardsCreated = 0;
  candidates.forEach(node => {
    const created = splitLongNodeIntoKnowledgeCards(node.id, { resplit: true, silent: true, batch: true });
    if (created.length > 0) {
      splitRootCount++;
      totalCardsCreated += created.length;
    }
  });

  indexDocumentMemorySections(state.nodes);
  analyzeAllNodesUrgency({ skipRender: true });
  stepWebAiLayout('thought_ingested', { skipRender: true });
  if (state.activeFocusNodeId && !state.nodes.some(n => n.id === state.activeFocusNodeId)) {
    const fallback = getProjectNodes()[0];
    if (fallback) setActiveFocusNode(fallback.id, { skipRender: true });
  }
  syncState({ replaceProject: true });
  renderAll();
  showProjectScanBanner(
    splitRootCount > 0
      ? `✅ Refreshed & split <strong>${splitRootCount}</strong> long node(s) into <strong>${totalCardsCreated}</strong> readable Knowledge Cards + updated live urgency.`
      : `✅ Refreshed all <strong>${getProjectNodes().length}</strong> project cards and recomputed live urgency.`,
    false
  );
  return totalCardsCreated;
}


function approveMergedSpec(clusterId, opts = {}) {
  const cluster = (state.merged_spec_clusters || []).find(c => c.cluster_id === clusterId);
  if (!cluster) return;
  const parent = state.nodes.find(n => n.id === cluster.parent_id);
  const childIdSet = new Set(cluster.child_ids || []);
  const stagedItems = (state.staging_nodes || []).filter(s => childIdSet.has(s.id));
  if (!stagedItems.length) return;

  if (opts.asSingleMergedCard) {
    const mergedId = 'merged-' + Math.random().toString(36).substring(2, 9);
    const parentTitle = parent ? humanizeSymbolName(parent.human_layer?.summary || parent.id) : (cluster.parent_id || 'Spec');
    const evidenceList = stagedItems.map(s => ({
      id: s.id,
      summary: s.human_layer?.summary || s.id,
      raw_immutable: (s.raw_immutable && s.raw_immutable.source_artifact)
        ? `${s.human_layer?.raw_notes || ''} [${s.raw_immutable.source_artifact}]`.trim()
        : (s.human_layer?.raw_notes || ''),
      content_hash: s.raw_immutable?.content_hash || ''
    }));
    const consolidatedText = stagedItems
      .map(s => `• ${s.human_layer?.summary || 'Note'}: ${s.human_layer?.raw_notes || ''}`)
      .join('\n');
    const mergedNode = {
      id: mergedId,
      node_id: mergedId,
      project_id: state.active_project_id,
      node_type: 'merged_spec',
      raw_parent_id: parent ? parent.id : null,
      type: 'task',
      room_cluster: parent?.ai_layer?.room_cluster || stagedItems[0]?.ai_layer?.room_cluster || 'Merged Specs',
      human_layer: {
        summary: `Merged Spec: ${parentTitle}`,
        raw_notes: consolidatedText,
        spatial_pos: computeNonOverlappingPos(parent ? [parent.id] : [], parent?.ai_layer?.room_cluster || 'Merged Specs'),
        manual_override_lock: false
      },
      ai_layer: {
        room_cluster: parent?.ai_layer?.room_cluster || stagedItems[0]?.ai_layer?.room_cluster || 'Merged Specs',
        source_pointer: `ConflictCluster:${clusterId}`,
        status: 'healthy',
        foreground_urgency: 2,
        helper_notes: `Consolidated ${stagedItems.length} overlapping notes into 1 MergedSpecCard.`,
        edges: parent ? [parent.id] : []
      },
      human_notes: consolidatedText,
      ai_explanation: `Consolidated ${stagedItems.length} overlapping notes for "${parentTitle}".`,
      merged_evidence: evidenceList,
      raw_immutable: {
        source_artifact: `ConflictCluster:${clusterId}`,
        content_hash: sha256Sync(consolidatedText),
        raw_text: consolidatedText
      }
    };
    ensureV32NodeFields(mergedNode);
    if (parent && !isDisjointLocked(mergedNode.id, parent.id)) {
      ensureV32NodeFields(parent);
      if (!parent.ai_layer.edges.includes(mergedNode.id)) parent.ai_layer.edges.push(mergedNode.id);
      if (!parent.topology.outputs_to.includes(mergedNode.id)) parent.topology.outputs_to.push(mergedNode.id);
      if (!mergedNode.topology.inputs_from.includes(parent.id)) mergedNode.topology.inputs_from.push(parent.id);
    }
    touchNodeSyncMeta(mergedNode, 'human_zone_input', {
      action: 'create',
      summary: `Approved 1 MergedSpecCard from ${stagedItems.length} overlapping notes`
    });
    state.nodes.push(mergedNode);
    state.staging_nodes = (state.staging_nodes || []).filter(s => !childIdSet.has(s.id));
    indexDocumentMemorySections(state.nodes);
    computeConnectorRelatednessForNode(mergedNode, getProjectNodes());
    runZonePostApprovalHandoff(mergedNode);
    if (typeof syncKbOnApproveOrResolve === 'function') {
      syncKbOnApproveOrResolve(mergedNode, 'merged_spec_approved', { skipRender: true });
    }
    bindZoneTempFocus(mergedNode.id, { mode: 'approved_shift', reason: 'MergedSpecCard approved', skipRender: true });
    detectConflictClusters();
    stepWebAiLayout('thought_ingested', { skipRender: true });
    syncState();
    renderAll();
    return;
  }

  let prevNode = parent || null;
  const committed = [];
  stagedItems.forEach((node, idx) => {
    ensureV32NodeFields(node);
    if (parent && !isDisjointLocked(node.id, parent.id)) {
      ensureV32NodeFields(parent);
      if (!parent.ai_layer.edges.includes(node.id)) parent.ai_layer.edges.push(node.id);
      if (!node.ai_layer.edges.includes(parent.id)) node.ai_layer.edges.push(parent.id);
      if (!parent.topology.outputs_to.includes(node.id)) parent.topology.outputs_to.push(node.id);
      if (!node.topology.inputs_from.includes(parent.id)) node.topology.inputs_from.push(parent.id);
    }
    if (prevNode && prevNode.id !== node.id && !isDisjointLocked(node.id, prevNode.id)) {
      if (!prevNode.ai_layer.edges.includes(node.id)) prevNode.ai_layer.edges.push(node.id);
      if (!node.ai_layer.edges.includes(prevNode.id)) node.ai_layer.edges.push(prevNode.id);
    }
    touchNodeSyncMeta(node, 'human_zone_input', {
      action: 'create',
      summary: `Approved split card "${node.human_layer?.summary || node.id}"`
    });
    state.nodes.push(node);
    committed.push(node);
    prevNode = node;
  });

  state.staging_nodes = (state.staging_nodes || []).filter(s => !childIdSet.has(s.id));
  indexDocumentMemorySections(state.nodes);
  // V3.6 Phase A: On Approve -> compute relatedness -> auto-pass to Zone AI brain -> propose Resolved
  committed.forEach(n => {
    computeConnectorRelatednessForNode(n, getProjectNodes());
    runZonePostApprovalHandoff(n);
  });
  if (typeof syncKbOnApproveOrResolve === 'function') {
    syncKbOnApproveOrResolve(committed, 'merged_split_approved', { skipRender: true });
  }
  if (committed[0]) {
    state.active_focus = committed[0].id;
    state.activeFocusNodeId = committed[0].id;
    state.focusNodeId = committed[0].id;
    state.zone_pinned_id = committed[0].id;
    state.zone_temp_focus_id = committed[0].id;
    try { localStorage.setItem('exocortex_zone_temp_focus_id', committed[0].id); } catch (_) {}
  }
  detectConflictClusters();
  stepWebAiLayout('thought_ingested', { skipRender: true });
  syncState();
  renderAll();
}

// Approve a staged node (1-by-1 human click approval)
function approveStaged(id) {
  const idx = state.staging_nodes.findIndex(n => n.id === id);
  if (idx > -1) {
    const node = state.staging_nodes.splice(idx, 1)[0];
    ensureV32NodeFields(node);
    if (node.raw_parent_id && !isDisjointLocked(node.id, node.raw_parent_id)) {
      const parent = state.nodes.find(n => n.id === node.raw_parent_id);
      if (parent) {
        ensureV32NodeFields(parent);
        if (!parent.ai_layer.edges.includes(node.id)) parent.ai_layer.edges.push(node.id);
        if (!node.ai_layer.edges.includes(parent.id)) node.ai_layer.edges.push(parent.id);
        if (!parent.topology.outputs_to.includes(node.id)) parent.topology.outputs_to.push(node.id);
        if (!node.topology.inputs_from.includes(parent.id)) node.topology.inputs_from.push(parent.id);
      }
    }
    state.nodes.push(node);
    indexDocumentMemorySections(state.nodes);
    autoOrganizeFocusNodeConnectors(node);
    computeConnectorRelatednessForNode(node, getProjectNodes());
    runZonePostApprovalHandoff(node);
    touchNodeSyncMeta(node, 'human_zone_input');
    state.active_focus = node.id;
    state.activeFocusNodeId = node.id;
    state.focusNodeId = node.id;
    state.zone_pinned_id = node.id;
    state.zone_temp_focus_id = node.id;
    try { localStorage.setItem('exocortex_zone_temp_focus_id', node.id); } catch (_) {}
    if (typeof syncKbOnApproveOrResolve === 'function') {
      syncKbOnApproveOrResolve(node, 'staged_approved', { skipRender: true });
    }
    syncFocusContextState(node, { reason: 'Approved staged idea into active knowledge graph' });
    recordAiWebEvent('approval', node.id, `Approved "${humanizeSymbolName(node.title || node.human_layer?.summary || node.id)}"`);
    detectConflictClusters();
    stepWebAiLayout('thought_ingested', { skipRender: true });
    syncState();
    renderAll();
  }
}

// Reject/Decline a staged node — keep open for Zone discussion instead of silently vanishing
function rejectStaged(id) {
  const idx = state.staging_nodes.findIndex(n => n.id === id);
  if (idx > -1) {
    const declined = state.staging_nodes.splice(idx, 1)[0];
    if (!Array.isArray(state.declined_debate_queue)) state.declined_debate_queue = [];
    const title = humanizeSymbolName(declined.human_layer?.summary || declined.title || declined.id);
    if (!state.declined_debate_queue.some(d => d.id === declined.id)) {
      state.declined_debate_queue.push({
        id: declined.id,
        kind: 'staged_node',
        title,
        room_cluster: declined.ai_layer?.room_cluster || declined.room_cluster || 'General',
        raw_notes: declined.human_layer?.raw_notes || '',
        node: declined,
        declined_at: new Date().toISOString()
      });
    }
    const focusNode = typeof getActiveFocusNode === 'function' ? getActiveFocusNode() : null;
    if (typeof getActiveZoneChatThread === 'function') {
      const thread = getActiveZoneChatThread(focusNode);
      thread.push({
        role: 'ai',
        text: `💬 Declined "${title}" — kept open here in the Zone so we can discuss, refine, or move it to another Room.`,
        pseudocode: '',
        staged_fix: ''
      });
    }
    detectConflictClusters();
    syncState();
    renderAll();
  }
}

function computeWhyHereReason(node, opts = {}) {
  if (!node) return 'Pick a focus card or paste notes in Zone to start.';
  if (opts.reason && String(opts.reason).trim()) return String(opts.reason).trim();
  const title = humanizeSymbolName(node.title || node.human_layer?.summary || node.id);
  const urg = typeof computeLiveUrgency === 'function' ? computeLiveUrgency(node) : { score: 1, reason: '' };
  if (node.question && !node.resolved) {
    return `Open goal on "${title}": ${node.question}`;
  }
  if (urg.score >= 7 && urg.reason) {
    return `High priority (${urg.score}/10): ${urg.reason}`;
  }
  if (node.ai_reasoning && node.ai_reasoning.last_thought) {
    return node.ai_reasoning.last_thought;
  }
  const linksCount = ((node.connectors && node.connectors.uses) ? node.connectors.uses.length : 0) + ((node.connectors && node.connectors.used_by) ? node.connectors.used_by.length : 0);
  return `Focused on "${title}" in ${node.room || 'General'} (${linksCount} direct link(s)).`;
}

function syncFocusContextState(node, opts = {}) {
  const activeId = node ? node.id : null;
  const activeRoom = node ? (node.room || node.ai_layer?.room_cluster || 'General') : (state.zone_room_filter || 'ALL');
  const reason = computeWhyHereReason(node, opts);
  state.focus_context_state = {
    active_focus_id: activeId,
    why_here_reason: reason,
    active_room_id: activeRoom
  };
  return state.focus_context_state;
}

function renderWhyHereBanner() {
  const el = document.getElementById('zone_why_here_banner');
  if (!el) return;
  const focusNode = typeof getZoneTempFocusNode === 'function' ? getZoneTempFocusNode() : getActiveFocusNode();
  const ctx = syncFocusContextState(focusNode, {
    reason: (state.lastFocusTransition && state.lastFocusTransition.toId === (focusNode && focusNode.id)) ? state.lastFocusTransition.reason : ''
  });
  if (!focusNode) {
    el.innerHTML = `<strong>🧭 Why You're Here:</strong> ${escapeHtml(ctx.why_here_reason)}`;
    return;
  }
  const title = humanizeSymbolName(focusNode.title || focusNode.human_layer?.summary || focusNode.id);
  const jargon = typeof getJargonLevel === 'function' ? getJargonLevel() : 'plain_english';
  const lastLog = (focusNode.ai_reasoning && Array.isArray(focusNode.ai_reasoning.execution_log) && focusNode.ai_reasoning.execution_log.length)
    ? focusNode.ai_reasoning.execution_log[focusNode.ai_reasoning.execution_log.length - 1]
    : null;
  const logChip = (lastLog && jargon !== 'plain_english')
    ? `<span style="margin-left:6px;padding:1px 6px;border-radius:999px;background:#DBEAFE;color:#1E40AF;font-size:0.62rem;font-weight:700;">🤖 ${escapeHtml(lastLog.action)} (${escapeHtml(lastLog.status)})</span>`
    : '';
  el.innerHTML = `<div><strong>🎯 ${escapeHtml(title)}</strong> <span style="color:var(--text-muted);">(${escapeHtml(ctx.active_room_id)})</span>${logChip}</div><div style="margin-top:2px;"><strong>🧭 Why Here:</strong> ${escapeHtml(ctx.why_here_reason)}</div>`;
}

function recordAiWebEvent(action, nodeId, summary) {
  state.last_ai_web_event = {
    ts: new Date().toISOString(),
    action: String(action || 'UPDATE_NODE'),
    nodeId: nodeId || null,
    summary: String(summary || '')
  };
  if (typeof renderWebAiLiveHud === 'function') renderWebAiLiveHud();
}

function renderWebAiLiveHud() {
  const focusChip = document.getElementById('web_ai_focus_chip');
  const actionChip = document.getElementById('web_ai_action_chip');
  const activeNode = getActiveFocusNode();
  if (focusChip) {
    focusChip.textContent = activeNode
      ? `Focus: ${humanizeSymbolName(activeNode.title || activeNode.human_layer?.summary || activeNode.id)}`
      : 'Focus: None';
  }
  if (actionChip) {
    const ev = state.last_ai_web_event || {};
    actionChip.textContent = ev.ts
      ? `Last AI Move: ${ev.action}${ev.summary ? ' — ' + ev.summary.slice(0, 56) : ''}`
      : 'Last AI Move: Idle';
  }
}

function inferDeterministicZoneActions(node, userText) {
  const txt = String(userText || '').trim();
  const actions = [];
  if (!node || !txt) return actions;

  if (/\b(mark resolved|resolve this|mark done|close question|problem solved|we'?re good)\b/i.test(txt)) {
    actions.push({ type: 'MARK_RESOLVED', status: 'applied', reason: 'User confirmed goal resolved' });
  }
  const linkMatch = txt.match(/\blink\s+(?:this\s+)?(?:to|with)\s+["']?([a-zA-Z0-9_\-\s]{3,48})["']?/i);
  if (linkMatch && linkMatch[1]) {
    const q = linkMatch[1].trim().toLowerCase();
    const target = getProjectNodes(node.project_id).find(n =>
      n.id !== node.id && (
        String(n.id).toLowerCase() === q ||
        String(n.title || n.human_layer?.summary || '').toLowerCase().includes(q)
      )
    );
    if (target) {
      actions.push({ type: 'LINK_NODES', status: 'applied', target_node_id: target.id, reason: `Linked to ${humanizeSymbolName(target.title || target.id)}` });
    }
  }
  const splitMatch = txt.match(/\bsplit\s+(?:out|into)?\s*[:\-]?\s*(.+)$/i);
  if (splitMatch && splitMatch[1] && splitMatch[1].trim().length >= 5) {
    actions.push({
      type: 'SPLIT_IDEA',
      status: 'staged',
      title: synthesizeIdeaTitle(splitMatch[1].trim()),
      contents: splitMatch[1].trim(),
      reason: 'Split idea requested in Zone'
    });
  }
  if (!actions.length && /\b(update|rename|set|change|note|rule|must|always|never)\b/i.test(txt)) {
    actions.push({
      type: 'UPDATE_NODE',
      status: 'applied',
      contents: txt,
      reason: 'Updated active node specification from Zone input'
    });
  }
  return actions;
}

function executeZoneKbActions(node, kbActions = [], aiThought = '', plannedActions = []) {
  if (!node) return [];
  ensureV32NodeFields(node);
  if (aiThought) node.ai_reasoning.last_thought = String(aiThought).trim();
  if (Array.isArray(plannedActions) && plannedActions.length) {
    node.ai_reasoning.planned_actions = plannedActions.map(a => String(a).toUpperCase()).slice(0, 8);
  }
  const appliedSummaries = [];
  (Array.isArray(kbActions) ? kbActions : []).forEach(act => {
    if (!act || !act.type) return;
    const actType = String(act.type).toUpperCase();
    const actStatus = act.status === 'staged' ? 'staged' : 'applied';
    const ts = new Date().toISOString();
    if (actType === 'UPDATE_NODE') {
      if (actStatus === 'applied') {
        if (act.title && String(act.title).trim()) {
          node.title = node.human_layer.summary = node.cognitive.title = String(act.title).trim();
        }
        if (act.room && String(act.room).trim()) {
          node.room = node.room_cluster = node.ai_layer.room_cluster = String(act.room).trim();
        }
        if (act.contents && String(act.contents).trim()) {
          const c = String(act.contents).trim();
          node.contents = c;
          if (!node.human_notes.includes(c)) node.human_notes = node.human_notes ? `${node.human_notes.trim()}\n• ${c}` : `• ${c}`;
          node.cognitive.human_intent_notes = node.human_notes.split(/\n+/).filter(Boolean);
          node.story_meaning.plain_meaning = c.slice(0, 420);
        }
        if (typeof syncNodeTriModalLogic === 'function') syncNodeTriModalLogic(node);
      } else if (act.contents) {
        node.suggested_fix = String(act.contents).trim();
      }
      appliedSummaries.push(`UPDATE_NODE (${actStatus})`);
      recordAiWebEvent('UPDATE_NODE', node.id, act.reason || node.title);
    } else if (actType === 'LINK_NODES') {
      const targetId = String(act.target_node_id || '').trim();
      const target = getProjectNodes(node.project_id).find(n => n.id === targetId);
      if (target && target.id !== node.id && !isDisjointLocked(node.id, target.id)) {
        ensureV32NodeFields(target);
        if (!node.connectors.uses.includes(target.id)) node.connectors.uses.push(target.id);
        if (!node.ai_layer.edges.includes(target.id)) node.ai_layer.edges.push(target.id);
        if (!node.topology.outputs_to.includes(target.id)) node.topology.outputs_to.push(target.id);
        if (!target.connectors.used_by.includes(node.id)) target.connectors.used_by.push(node.id);
        if (!target.topology.inputs_from.includes(node.id)) target.topology.inputs_from.push(node.id);
        const closeness = typeof act.closeness === 'number' ? Math.max(0.1, Math.min(1.0, act.closeness)) : 0.78;
        node.connectors.closeness_scores[target.id] = closeness;
        target.connectors.closeness_scores[node.id] = closeness;
        if (!node.story_meaning.related_topics.includes(target.room)) node.story_meaning.related_topics.push(target.room);
        appliedSummaries.push(`LINK_NODES -> ${humanizeSymbolName(target.title)}`);
        recordAiWebEvent('LINK_NODES', target.id, `${humanizeSymbolName(node.title)} → ${humanizeSymbolName(target.title)}`);
      }
    } else if (actType === 'SPLIT_IDEA') {
      const childTitle = String(act.title || synthesizeIdeaTitle(act.contents || 'Sub Idea')).trim();
      const childBody = String(act.contents || act.reason || childTitle).trim();
      const childId = 'split-' + Math.random().toString(36).substring(2, 8);
      const childNode = {
        id: childId, node_id: childId, project_id: node.project_id || state.active_project_id,
        node_type: 'task', raw_parent_id: node.id, type: 'task',
        human_layer: { summary: childTitle, raw_notes: childBody, spatial_pos: { x: (node.human_layer?.spatial_pos?.x || 200) + 280, y: (node.human_layer?.spatial_pos?.y || 200) + 60, z: 0 }, manual_override_lock: false },
        ai_layer: { room_cluster: act.room || node.room || 'General', source_pointer: `ZoneSplit:${node.id}`, status: 'healthy', foreground_urgency: 2, helper_notes: childBody, edges: [node.id] }
      };
      ensureV32NodeFields(childNode);
      if (actStatus === 'applied') {
        state.nodes.push(childNode);
        if (!node.connectors.uses.includes(childId)) node.connectors.uses.push(childId);
        if (!node.ai_layer.edges.includes(childId)) node.ai_layer.edges.push(childId);
        node.connectors.closeness_scores[childId] = 0.85;
      } else {
        state.staging_nodes.push(childNode);
      }
      appliedSummaries.push(`SPLIT_IDEA: ${childTitle} (${actStatus})`);
      recordAiWebEvent('SPLIT_IDEA', actStatus === 'applied' ? childId : node.id, childTitle);
    } else if (actType === 'MARK_RESOLVED') {
      if (actStatus === 'applied') {
        node.resolved = node.question_answered = true;
        node.proposed_resolved = false;
        node.question = node.active_question = '';
        if (node.cognitive) node.cognitive.active_question = '';
        node.verify_emotion.status = 'PASS';
        node.verify_emotion.urgency_score = 1.0;
        node.ai_layer.status = 'healthy';
        if (Array.isArray(node.projected_issues) && node.projected_issues.length) {
          node.resolved_issues = Array.from(new Set([...(node.resolved_issues || []), ...node.projected_issues]));
          node.projected_issues = [];
        }
        if (typeof transitionNodeState === 'function') transitionNodeState(node, 'VERIFIED_DONE', 'zone_kb_mark_resolved');
        computeLiveUrgency(node);
      } else {
        node.proposed_resolved = true;
      }
      appliedSummaries.push(`MARK_RESOLVED (${actStatus})`);
      recordAiWebEvent('MARK_RESOLVED', node.id, node.title);
    }
    node.ai_reasoning.execution_log.push({ ts, action: `${actType}${act.reason ? ': ' + act.reason : ''}`, status: actStatus });
  });
  node.ai_reasoning.execution_log = node.ai_reasoning.execution_log.slice(-25);
  return appliedSummaries;
}

function _rankEmotionUrgencyStack(projNodes, activeNode) {
  const urgencyStack = { urgent: [], current: null, next: [], last: [] };
  const errorDriftIndicators = [];
  projNodes.filter(n => n && !n.archived).map(n => {
    ensureV32NodeFields(n);
    const u = typeof computeLiveUrgency === 'function' ? computeLiveUrgency(n) : { score: n.verify_emotion?.urgency_score || 1, emotion_breakdown: n.emotion_breakdown || {} };
    const badge = typeof formatNodeOrRoomUrgencyBadge === 'function' ? formatNodeOrRoomUrgencyBadge(n) : { score: u.score || 2 };
    const effScore = Number(badge.score || 2);
    const drivers = Array.isArray((n.emotion_breakdown || u.emotion_breakdown || {}).drivers) ? (n.emotion_breakdown || u.emotion_breakdown).drivers : [];
    const isResolved = Boolean(n.resolved || n.lifecycle_state === 'VERIFIED_DONE' || n.stage_state === 'COMMITTED_CODE');
    const isSkipped = Boolean(n.urgency_skipped || (state.skipped_node_ids || []).includes(n.id));
    const hasDrift = (n.lean_check?.status === 'FAILED') ||
      drivers.some(d => /STATE_DRIFT|DRIFT|CONFLICT|CONTRADICT|FAIL|BLOCKER|CYCLE/i.test(String(d))) ||
      Boolean(n.conflict_reason) ||
      ['broken', 'spec_conflict'].includes(n.ai_layer?.status) || ['FAIL', 'DEVICE_CONFLICT', 'ENV_BLOCKER'].includes(n.verify_emotion?.status);
    if (hasDrift && !isResolved) {
      const flags = [];
      if (drivers.some(d => String(d).includes('STATE_DRIFT'))) flags.push('STATE_DRIFT');
      if (n.conflict_reason || n.ai_layer?.status === 'spec_conflict') flags.push('SPEC_CONFLICT');
      if (n.lean_check?.status === 'FAILED' || n.ai_layer?.status === 'broken' || ['FAIL', 'ENV_BLOCKER'].includes(n.verify_emotion?.status)) flags.push('LEAN_OR_SANDBOX_FAIL');
      if (n.tri_modal?.ai_logic_contradicts) flags.push('AI_LOGIC_CONTRADICTS');
      errorDriftIndicators.push({
        nodeId: n.id, title: humanizeSymbolName(n.title || n.human_layer?.summary || n.id),
        room: n.room || n.ai_layer?.room_cluster || 'General', score: effScore,
        flags: flags.length ? flags : ['ATTENTION_NEEDED'],
        reason: n.conflict_reason || (n.lean_check?.errors && n.lean_check.errors[0]) || n.emotion_breakdown?.connection_story || drivers[0] || 'Requires co-thought resolution'
      });
    }
    return {
      node: n, id: n.id, title: humanizeSymbolName(n.title || n.human_layer?.summary || n.id),
      room: badge.roomTitle || n.room || n.ai_layer?.room_cluster || 'General', score: effScore,
      isResolved, isSkipped, hasDrift, isBlocker: Boolean((n.question_type === 'BLOCKER' || effScore >= 7 || hasDrift) && !isResolved)
    };
  }).sort((a, b) => b.score - a.score).forEach(item => {
    if (activeNode && item.id === activeNode.id) urgencyStack.current = item;
    else if (!item.isResolved && !item.isSkipped && (item.score >= 7 || item.isBlocker)) urgencyStack.urgent.push(item);
    else if ((item.isResolved && !item.hasDrift) || item.isSkipped || item.score <= 2) urgencyStack.last.push(item);
    else urgencyStack.next.push(item);
  });
  return { urgencyStack, errorDriftIndicators };
}

function buildEmotionGoalModel(focusNode = null, projNodesInput = null) {
  const projNodes = Array.isArray(projNodesInput) ? projNodesInput : getProjectNodes();
  const active = focusNode || (typeof getActiveFocusNode === 'function' ? getActiveFocusNode() : null) || projNodes[0] || null;
  const projectId = (active && active.project_id) || state.active_project_id || 'Default';
  const summation = typeof computeSummationMajorGoal === 'function'
    ? computeSummationMajorGoal(projectId)
    : { major_goal: `${projectId} Architecture`, behavior_summary: '', sub_goals: [] };
  const activeRoom = (active && (active.room || active.ai_layer?.room_cluster)) || 'General';
  const roomSub = (summation.sub_goals || []).find(sg => sg.goal === activeRoom) || null;
  const activeTitle = active ? humanizeSymbolName(active.title || active.human_layer?.summary || active.id) : 'No active node';
  const activeGoal = active ? (active.micro_summary?.ai_goal || active.story_meaning?.plain_meaning || active.ai_explanation || activeTitle) : 'Select a card in Zone.';
  const downstream = active ? (active.connectors?.used_by || active.topology?.outputs_to || []).map(id => projNodes.find(n => n.id === id)).filter(Boolean).map(n => humanizeSymbolName(n.title || n.human_layer?.summary || n.id)) : [];

  const goalChain = [
    { level: 'Major Goal', label: summation.major_goal || projectId, detail: summation.behavior_summary || `${projNodes.length} node(s)` },
    { level: 'Room Sub-Goal', label: activeRoom, detail: roomSub ? `${roomSub.resolved}/${roomSub.total} resolved` : 'Active module' },
    { level: 'Node Goal', label: activeTitle, detail: activeGoal },
    { level: 'Downstream Impact', label: downstream.length ? downstream.join(', ') : 'Leaf contract', detail: `${downstream.length} dependent(s)` }
  ];

  const { urgencyStack, errorDriftIndicators } = _rankEmotionUrgencyStack(projNodes, active);
  const bridgeAlignment = active
    ? (active.lean_locked ? 'PAUSED_IN_CO_THOUGHT: Formal logic locked pending human resolution.'
      : (active.tri_modal?.ai_logic_contradicts ? 'DRIFT_DETECTED: AI logic contradicts human story intent.'
      : (active.resolved || active.verify_emotion?.status === 'PASS' ? 'ALIGNED: Story intent, AI logic, and contract advance the goal.'
      : 'ACTIVE_BRIDGE: Node logic contributes to the Room goal; verify contract in Wiki/Logic.')))
    : 'NO_FOCUS';

  return {
    project_id: projectId,
    story_context: {
      major_goal: summation.major_goal || projectId, behavior_summary: summation.behavior_summary || '',
      active_room: activeRoom,
      raw_story: String(active ? (active.raw_immutable?.raw_text || active.human_notes || active.human_layer?.raw_notes || active.contents || '') : '').trim(),
      connection_story: (active && (active.emotion_breakdown?.connection_story || active.story_meaning?.why_belongs)) || ''
    },
    goal_chain: goalChain, urgency_stack: urgencyStack, error_drift_indicators: errorDriftIndicators.slice(0, 8),
    story_to_logic_bridge: {
      node_id: active ? active.id : null, node_title: activeTitle,
      human_intent: String(active ? (active.tri_modal?.human_text || active.story_meaning?.plain_meaning || active.human_notes || '') : '').trim(),
      ai_logic: String(active ? (active.tri_modal?.ai_logic || active.pseudocode || active.story_meaning?.logic_flow || active.ai_explanation || '') : '').trim(),
      formal_spec: String(active ? (active.tri_modal?.lean_code || active.micro_summary?.inputs_outputs || active.ai_layer?.source_pointer || '') : '').trim(),
      alignment_status: bridgeAlignment
    }
  };
}

function renderEmotionView() {
  const container = document.getElementById('emotion_story_container');
  if (!container) return;
  const projNodes = getProjectNodes();
  const focusNode = getActiveFocusNode() || projNodes[0] || null;
  if (!focusNode) {
    container.innerHTML = `<div class="emotion-story-card"><h4>No Active Focus</h4><p>Select or create a card in Zone to view its plain-English story meaning and graph belonging.</p></div>`;
    return;
  }
  ensureV32NodeFields(focusNode);
  const urgInfo = computeLiveUrgency(focusNode);
  const eb = focusNode.emotion_breakdown || urgInfo.emotion_breakdown || {};
  const title = humanizeSymbolName(focusNode.title || focusNode.human_layer?.summary || focusNode.id);
  const sm = focusNode.story_meaning || {};
  const plainMeaning = formatAiLogicForJargon(sm.plain_meaning || focusNode.ai_explanation || focusNode.contents || '', focusNode) || 'No plain-English summary recorded yet.';
  const whyBelongs = sm.why_belongs || `Belongs in "${focusNode.room}" within ${focusNode.project_id}.`;
  const logicFlow = formatAiLogicForJargon(sm.logic_flow || focusNode.pseudocode || focusNode.tri_modal?.ai_logic || '', focusNode) || 'No step-by-step logic flow recorded yet.';

  const drivers = Array.isArray(eb.drivers) && eb.drivers.length ? eb.drivers : ['System nominal'];
  const resolutions = Array.isArray(eb.resolution_paths) ? eb.resolution_paths : [];
  const driverChipsHtml = drivers.map(d => `<span class="emotion-driver-chip${String(d).includes('STATE_DRIFT') ? ' driver-drift' : ''}">${escapeHtml(d)}</span>`).join('');
  const resolutionHtml = resolutions.length
    ? `<ol class="emotion-resolution-list">${resolutions.map(r => `<li>${escapeHtml(r)}</li>`).join('')}</ol>`
    : `<div style="font-size:0.75rem;color:var(--text-muted);">No open issues — this card is verified clean.</div>`;
  const tierClass = eb.score >= 7 ? 'tier-blocker' : (eb.score <= 1 ? 'tier-healthy' : '');

  const usesIds = Array.isArray(focusNode.connectors?.uses) ? focusNode.connectors.uses : [];
  const usedByIds = Array.isArray(focusNode.connectors?.used_by) ? focusNode.connectors.used_by : [];
  const scores = focusNode.connectors?.closeness_scores || {};

  const renderLinkItem = (id, dirLabel) => {
    const t = projNodes.find(n => n.id === id);
    if (!t) return '';
    const score = typeof scores[id] === 'number' ? scores[id] : 0.5;
    const pct = Math.round(score * 100);
    return `<div class="connector-closeness-row" style="cursor:pointer;" onclick="selectFocus('${t.id}')">
      <span>${dirLabel} <strong>${escapeHtml(humanizeSymbolName(t.title || t.human_layer?.summary || t.id))}</strong> <span style="color:var(--text-muted);">(${escapeHtml(t.room || t.ai_layer?.room_cluster || 'General')})</span></span>
      <span style="display:flex;align-items:center;gap:6px;">
        <span class="closeness-bar-wrap"><span class="closeness-bar-fill" style="width:${pct}%;"></span></span>
        <strong>${score.toFixed(2)}</strong>
      </span>
    </div>`;
  };

  const relatedTopics = Array.from(new Set([
    ...(Array.isArray(sm.related_topics) ? sm.related_topics : []),
    focusNode.room,
    ...usesIds.map(id => projNodes.find(n => n.id === id)?.room).filter(Boolean),
    ...usedByIds.map(id => projNodes.find(n => n.id === id)?.room).filter(Boolean)
  ].filter(Boolean)));

  const topicChips = relatedTopics.map(t => `<span class="web-chip">${escapeHtml(t)}</span>`).join('');
  const connectedHtml = [
    ...usedByIds.map(id => renderLinkItem(id, '⬅️ Upstream')),
    ...usesIds.map(id => renderLinkItem(id, '➡️ Downstream'))
  ].filter(Boolean).join('') || `<div style="font-size:0.74rem;color:var(--text-muted);">No direct upstream or downstream topics linked yet.</div>`;

  const goalModel = buildEmotionGoalModel(focusNode, projNodes);
  const goalChainHtml = goalModel.goal_chain.map((s, i) => `<div style="display:flex;gap:6px;padding:4px 0;${i > 0 ? 'border-top:1px dashed #E2E8F0;' : ''}"><span style="font-size:0.64rem;font-weight:800;background:#E0E7FF;color:#1E3A8A;padding:1px 6px;border-radius:999px;white-space:nowrap;">${escapeHtml(s.level)}</span><div style="font-size:0.72rem;"><strong>${escapeHtml(s.label)}</strong><div style="color:var(--text-muted);font-size:0.68rem;">${escapeHtml(String(s.detail || '').slice(0, 160))}</div></div></div>`).join('');
  const laneHtml = (items, empty) => (!items || !items.length) ? `<div style="font-size:0.68rem;color:var(--text-muted);">${escapeHtml(empty)}</div>` : items.slice(0, 5).map(it => `<div class="urgency-stack-item" onclick="selectFocus('${it.id}')"><div style="display:flex;justify-content:space-between;"><strong>${escapeHtml(it.title)}</strong><span>⚡ ${it.score}/10</span></div><div style="font-size:0.64rem;color:var(--text-muted);">${escapeHtml(it.room)}${it.hasDrift ? ' · ⚠️ Drift' : ''}</div></div>`).join('');
  const driftHtml = goalModel.error_drift_indicators.length
    ? goalModel.error_drift_indicators.map(d => `<div class="drift-callout-card" style="cursor:pointer;" onclick="selectFocus('${d.nodeId}')"><div style="display:flex;justify-content:space-between;gap:6px;"><strong>⚠️ ${escapeHtml(d.title)} (${escapeHtml(d.room)})</strong><span>${d.flags.map(f => `<code>${escapeHtml(f)}</code>`).join(' ')} · ⚡ ${d.score}/10</span></div><div style="font-size:0.69rem;margin-top:2px;">${escapeHtml(String(d.reason || '').slice(0, 180))}</div></div>`).join('')
    : `<div style="font-size:0.72rem;color:var(--success);background:#ECFDF5;border:1px solid #A7F3D0;border-radius:8px;padding:7px 10px;">✅ Zero drift or blocker flags across ${projNodes.length} node(s).</div>`;
  const bridge = goalModel.story_to_logic_bridge;

  const goalRooms = (state.goal_rooms || []).filter(r => !r.project_id || r.project_id === state.active_project_id);
  const failedLeanNodes = projNodes.filter(n => n.lean_check?.status === 'FAILED' || ['lean_logic_fail', 'ai_logic_contradicts'].includes(n.tri_modal?.lean_status));
  const roomRollupHtml = goalRooms.length ? `
    <div class="emotion-story-card" style="margin-bottom:10px;border-left:4px solid #7C3AED;">
      <h4>🔥 Goal Room Urgency Roll-Up &amp; Lean/Logic Failure Diagnostics (${goalRooms.length} rooms · ${failedLeanNodes.length} Lean failures)</h4>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:8px;margin-top:6px;">
        ${goalRooms.map(rm => {
          const st = rm.room_urgency_stats || {};
          const badgeBg = rm.status === 'APPROVED_COMMITTED' ? '#DCFCE7' : (rm.status === 'TEMP_FOCUS_ROOM' ? '#DBEAFE' : '#FEF3C7');
          const badgeFg = rm.status === 'APPROVED_COMMITTED' ? '#166534' : (rm.status === 'TEMP_FOCUS_ROOM' ? '#1E40AF' : '#92400E');
          return `<div onclick="enterTempFocusRoom('${rm.room_id}')" style="cursor:pointer;padding:8px;border:1px solid var(--border-color);border-radius:6px;background:var(--bg-color);">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:4px;">
              <strong style="font-size:0.76rem;">${escapeHtml(rm.goal_title)}</strong>
              <span style="font-size:0.6rem;font-weight:700;padding:2px 6px;border-radius:999px;background:${badgeBg};color:${badgeFg};">${escapeHtml(rm.status)}</span>
            </div>
            <div style="font-size:0.69rem;color:var(--text-muted);margin-top:4px;">Max: <strong>${st.max_urgency || 1}/10</strong> · Mean: <strong>${st.mean_urgency || 1}/10</strong> · Lean Fail: <strong style="color:${st.failed_lean_count ? '#DC2626' : '#059669'};">${st.failed_lean_count || 0}</strong> · Unapproved: <strong>${st.unapproved_count || 0}</strong></div>
          </div>`;
        }).join('')}
      </div>
      ${failedLeanNodes.length ? `<div style="margin-top:8px;display:flex;flex-direction:column;gap:4px;">${failedLeanNodes.map(fn => `<div onclick="setActiveFocusNode('${fn.id}')" style="cursor:pointer;padding:6px 8px;background:#FEF2F2;border:1px solid #FCA5A5;border-radius:6px;font-size:0.7rem;color:#991B1B;"><strong>🔴 ${escapeHtml(humanizeSymbolName(fn.human_layer?.summary || fn.id))} (${escapeHtml(fn.lean_check?.status || 'FAILED')}):</strong> ${escapeHtml((fn.lean_check?.errors || fn.projected_issues || ['Lean check failed']).join(' | '))}</div>`).join('')}</div>` : ''}
    </div>` : '';

  container.innerHTML = `
    ${roomRollupHtml}
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
      <div>
        <div style="font-size:1.05rem;font-weight:800;">${escapeHtml(title)}</div>
        <div style="font-size:0.72rem;color:var(--text-muted);">Room: <strong>${escapeHtml(focusNode.room)}</strong> · State: <code>${escapeHtml(focusNode.lifecycle_state || 'RAW_INTAKE')}</code> [${escapeHtml(focusNode.sub_state || 'CHECKING')}] · ${renderEmotionBadgeHtml(focusNode)}</div>
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;">
        <button type="button" class="secondary" onclick="toggleMuteFanOut('${focusNode.id}')" style="padding:4px 10px;font-size:0.72rem;">${focusNode.fan_out_muted ? '🔊 Unmute Fan-Out' : '🔇 Mute Fan-Out'}</button>
        <button type="button" class="secondary" onclick="switchExocortexView('wiki')" style="padding:4px 10px;font-size:0.72rem;">📖 Open Wiki/Logic</button>
        <button type="button" onclick="handoffResolutionToZone('${focusNode.id}')" style="padding:4px 11px;font-size:0.72rem;background:#2563EB;color:#fff;font-weight:700;">🧠 Resolve in Zone</button>
      </div>
    </div>
    <div class="emotion-goal-grid" style="margin-bottom:10px;">
      <div class="emotion-story-card"><h4>🎯 Goal Chain &amp; Story Context</h4><div style="font-size:0.7rem;color:var(--text-muted);margin-bottom:4px;">${escapeHtml(goalModel.story_context.behavior_summary || '')}</div>${goalChainHtml}</div>
      <div class="story-logic-bridge-card"><h4 style="margin-bottom:4px;">🧬 Story-to-Logic Bridge</h4><div style="font-size:0.68rem;font-weight:700;color:#5B21B6;margin-bottom:4px;">${escapeHtml(bridge.alignment_status)}</div><div style="margin-bottom:3px;"><strong>🧠 Human Intent:</strong> ${escapeHtml(bridge.human_intent || plainMeaning)}</div><div style="margin-bottom:3px;"><strong>🤖 AI Logic:</strong> ${escapeHtml(formatAiLogicForJargon(bridge.ai_logic || logicFlow, focusNode) || 'Pending')}</div><details style="margin-top:4px;font-size:0.69rem;"><summary style="cursor:pointer;font-weight:700;color:#1E3A8A;">📐 View Full Contract &amp; Lean 4 Proof</summary><pre style="margin-top:4px;white-space:pre-wrap;font-size:0.67rem;background:#fff;padding:6px;border-radius:6px;border:1px solid #DDD6FE;">${escapeHtml(bridge.formal_spec || focusNode.ai_layer?.source_pointer || 'None')}</pre></details></div>
    </div>
    <div class="emotion-story-card" style="margin-bottom:10px;">
      <h4>📊 Urgency Stack (urgent → current → next → last)</h4>
      <div class="urgency-stack-grid">
        <div class="urgency-lane urgency-lane-urgent"><strong style="font-size:0.72rem;color:#991B1B;">🔥 URGENT (${goalModel.urgency_stack.urgent.length})</strong>${laneHtml(goalModel.urgency_stack.urgent, 'No critical blockers')}</div>
        <div class="urgency-lane urgency-lane-current"><strong style="font-size:0.72rem;color:#1E40AF;">🎯 CURRENT</strong>${laneHtml(goalModel.urgency_stack.current ? [goalModel.urgency_stack.current] : [], 'No active focus')}</div>
        <div class="urgency-lane urgency-lane-next"><strong style="font-size:0.72rem;color:#92400E;">⏭️ NEXT (${goalModel.urgency_stack.next.length})</strong>${laneHtml(goalModel.urgency_stack.next, 'Queue clear')}</div>
        <div class="urgency-lane urgency-lane-last"><strong style="font-size:0.72rem;color:#475569;">🧊 LAST (${goalModel.urgency_stack.last.length})</strong>${laneHtml(goalModel.urgency_stack.last, 'None deferred')}</div>
      </div>
    </div>
    <div class="emotion-story-card" style="margin-bottom:10px;"><h4>🚨 Error &amp; Drift Callouts (${goalModel.error_drift_indicators.length})</h4><div style="display:flex;flex-direction:column;gap:6px;">${driftHtml}</div></div>
    <div class="emotion-breakdown-card ${tierClass}" style="margin-bottom:12px;">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
        <strong style="font-size:0.82rem;">⚡ Why This Score (${formatNodeOrRoomUrgencyBadge(focusNode).text} · ${escapeHtml(eb.tier || 'ROOM_SCOPED')}) + How to Resolve</strong>
        <span style="font-size:0.69rem;color:var(--text-muted);">Question Type: <strong>${escapeHtml(focusNode.question_type || 'PREF')}</strong> · Fan-Out Muted: <strong>${focusNode.fan_out_muted ? 'Yes' : 'No'}</strong></span>
      </div>
      <div class="emotion-drivers-row">${driverChipsHtml}</div>
      <div style="font-size:0.75rem;color:var(--text-color);"><strong>🔗 Connection Story:</strong> ${escapeHtml(eb.connection_story || whyBelongs)}</div>
      <div><strong style="font-size:0.75rem;">🛠️ Resolution Paths:</strong>${resolutionHtml}</div>
    </div>
    <div class="emotion-story-grid">
      <div class="emotion-story-card"><h4>📖 Plain-English Story Meaning</h4><p>${escapeHtml(plainMeaning)}</p></div>
      <div class="emotion-story-card"><h4>🧩 Why It Belongs in the Graph</h4><p>${escapeHtml(whyBelongs)}</p></div>
      <div class="emotion-story-card"><h4>🔀 Core Logic Flow</h4><p style="white-space:pre-line;">${escapeHtml(logicFlow)}</p></div>
      <div class="emotion-story-card"><h4>🔗 How Related Topics Connect</h4><div class="web-chips-row" style="margin-bottom:6px;">${topicChips}</div><div style="display:flex;flex-direction:column;gap:4px;">${connectedHtml}</div></div>
    </div>`;
}

// Render all 4 Views (decoupled so static inputs never lose focus)
function renderAll() {
  if (typeof renderGlobalFocusContextPill === 'function') renderGlobalFocusContextPill();
  if (typeof renderWhyHereBanner === 'function') renderWhyHereBanner();
  renderFocusShiftBanner();
  renderStagingBar();
  renderPinnedZoneCard();
  renderRoomsTabs();
  renderRoomsWikiCard();
  renderRoomsQueueList();
  renderWebView();
  if (typeof renderEmotionView === 'function') renderEmotionView();
  if (typeof renderV36Wireframe === 'function') renderV36Wireframe();
}

let _pennyRenderTimer = null;
let _pennyRenderRaf = null;
function scheduleRender(reason = 'manual', opts = {}) {
  if (opts && opts.immediate) {
    if (_pennyRenderTimer) { clearTimeout(_pennyRenderTimer); _pennyRenderTimer = null; }
    if (_pennyRenderRaf && typeof cancelAnimationFrame === 'function') { cancelAnimationFrame(_pennyRenderRaf); _pennyRenderRaf = null; }
    renderAll();
    return;
  }
  if (_pennyRenderTimer || _pennyRenderRaf) return;
  const run = () => {
    _pennyRenderTimer = null;
    _pennyRenderRaf = null;
    renderAll();
  };
  if (typeof requestAnimationFrame === 'function') {
    _pennyRenderRaf = requestAnimationFrame(() => {
      _pennyRenderTimer = setTimeout(run, 0);
    });
  } else {
    _pennyRenderTimer = setTimeout(run, 16);
  }
}

function commitStateChange(originSource = 'state_commit', opts = {}) {
  if (opts.sync !== false && typeof syncState === 'function') {
    syncState(opts.syncOpts || {});
  }
  scheduleRender(originSource, { immediate: Boolean(opts.immediate) });
}

function sha256Sync(str) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return ((h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0')).repeat(4);
}

function formatTimeAgo(ts) {
  if (!ts) return 'just now';
  const diffSec = Math.floor((Date.now() - new Date(ts).getTime()) / 1000);
  if (Number.isNaN(diffSec) || diffSec < 10) return 'just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

function hydrateGlobalAuditLedgerFromNodes() {
  const byId = new Map();
  (state.global_audit_ledger || []).forEach(r => {
    if (r && r.receiptId) byId.set(r.receiptId, r);
  });
  (state.nodes || []).forEach(n => {
    const ledger = (n && n.verify_emotion && Array.isArray(n.verify_emotion.receipts_ledger)) ? n.verify_emotion.receipts_ledger : [];
    ledger.forEach(r => {
      if (!r) return;
      const rid = r.receiptId || `legacy-${n.id}-${r.ts || ''}`;
      if (!byId.has(rid)) {
        byId.set(rid, {
          receiptId: rid,
          ts: r.ts || new Date(0).toISOString(),
          userId: r.userId || r.actor || 'penny',
          displayName: r.displayName || r.userId || r.actor || 'penny',
          action: r.action || r.trigger || 'update',
          summary: r.summary || r.diff || `${r.trigger || 'Edit'} on ${n.human_layer?.summary || n.id}`,
          nodeId: r.nodeId || n.id,
          nodeTitle: r.nodeTitle || n.human_layer?.summary || n.id,
          projectId: n.project_id || state.active_project_id,
          prevSnapshot: r.prevSnapshot || null
        });
      }
    });
  });
  state.global_audit_ledger = Array.from(byId.values())
    .sort((a, b) => Date.parse(b.ts || 0) - Date.parse(a.ts || 0))
    .slice(0, 80);
}

function toggleAuditLedgerPanel() {
  const panel = document.getElementById('audit_ledger_panel');
  if (!panel) return;
  const isHidden = panel.style.display === 'none' || panel.style.display === '';
  panel.style.display = isHidden ? 'flex' : 'none';
  if (isHidden) renderAuditLedgerPanel();
}

function renderAuditLedgerPanel() {
  const container = document.getElementById('audit_ledger_list');
  const btn = document.getElementById('btn_audit_ledger');
  const list = state.global_audit_ledger || [];
  if (btn) btn.textContent = `📜 User Audit & Undo (${list.length})`;
  if (!container) return;
  if (!list.length) {
    container.innerHTML = `<div style="color:var(--text-muted);font-style:italic;padding:4px 0;">No edits recorded yet. Every user create/edit/delete/chat action will appear here with 1-click Undo.</div>`;
    return;
  }
  container.innerHTML = list.map(item => {
    const timeAgo = formatTimeAgo(item.ts);
    const user = escapeHtml(item.displayName || item.userId || 'penny');
    const summary = escapeHtml(item.summary || item.action || 'Edited card');
    const canUndo = item.action === 'create' || item.action === 'delete' || Boolean(item.prevSnapshot);
    const undoBtn = canUndo
      ? `<button type="button" onclick="undoUserReceipt('${item.receiptId}')" style="padding:2px 7px;font-size:0.64rem;background:#FEF3C7;color:#92400E;border:1px solid #F59E0B;border-radius:4px;font-weight:700;cursor:pointer;flex-shrink:0;">↩ Undo</button>`
      : `<span style="font-size:0.62rem;color:var(--text-muted);flex-shrink:0;">Logged</span>`;
    return `<div style="display:flex;justify-content:space-between;align-items:center;background:#fff;border:1px solid var(--border-color);border-radius:5px;padding:4px 8px;gap:8px;">
      <div style="flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
        <strong style="color:#1E40AF;">👤 ${user}</strong> <span style="color:var(--text-muted);">(${timeAgo})</span>: <span>${summary}</span>
      </div>
      ${undoBtn}
    </div>`;
  }).join('');
}


function undoLastUserAction() {
  const list = (state.global_audit_ledger || []).filter(item => item.action === 'create' || item.action === 'delete' || Boolean(item.prevSnapshot));
  if (!list.length) {
    alert('No undoable user edits found.');
    return;
  }
  undoUserReceipt(list[0].receiptId);
}

function undoUserReceipt(receiptId) {
  const ledger = state.global_audit_ledger || [];
  const entry = ledger.find(r => r.receiptId === receiptId);
  if (!entry) {
    alert('Receipt not found or already undone.');
    return;
  }
  const nodeIdx = state.nodes.findIndex(n => n.id === entry.nodeId);
  if (entry.action === 'create' && nodeIdx >= 0) {
    markNodeDeletedId(entry.nodeId);
    state.nodes.splice(nodeIdx, 1);
  } else if (entry.action === 'delete' && entry.prevSnapshot) {
    const deletedSet = getDeletedNodeIdsSet();
    deletedSet.delete(entry.nodeId);
    try { localStorage.setItem('exocortex_deleted_ids', JSON.stringify(Array.from(deletedSet))); } catch (_) {}
    const restored = JSON.parse(JSON.stringify(entry.prevSnapshot));
    ensureV32NodeFields(restored);
    restored.sync_meta.updated_at = new Date().toISOString();
    restored.sync_meta.user_id = state.user_id || 'penny';
    restored.sync_meta.origin_source = 'human_undo';
    state.nodes.push(restored);
  } else if (entry.prevSnapshot && nodeIdx >= 0) {
    const restored = JSON.parse(JSON.stringify(entry.prevSnapshot));
    ensureV32NodeFields(restored);
    restored.sync_meta.updated_at = new Date().toISOString();
    restored.sync_meta.user_id = state.user_id || 'penny';
    restored.sync_meta.origin_source = 'human_undo';
    state.nodes[nodeIdx] = restored;
  } else {
    alert('No prior snapshot stored for this edit.');
    return;
  }

  state.global_audit_ledger = (state.global_audit_ledger || []).filter(r => r.receiptId !== receiptId);
  try {
    localStorage.setItem('exocortex_audit_ledger', JSON.stringify(state.global_audit_ledger.slice(0, 40)));
  } catch (_) {}
  syncState();
  renderAll();
  renderAuditLedgerPanel();
}

function touchNodeSyncMeta(node, originSource = 'human_node_inspector', actionInfo = null) {
  if (!node) return;
  if (!node.sync_meta) node.sync_meta = {};
  const userId = state.user_id || 'penny';
  const displayName = state.display_name || userId || 'penny';
  const now = new Date().toISOString();
  node.sync_meta.updated_at = now;
  node.sync_meta.device_id = state.device_id || 'pc';
  node.sync_meta.user_id = userId;
  node.sync_meta.origin_source = originSource;
  if (node.sync_meta.conflict_copy === undefined) node.sync_meta.conflict_copy = null;

  if (!node.verify_emotion || typeof node.verify_emotion !== 'object') node.verify_emotion = {};
  if (!Array.isArray(node.verify_emotion.receipts_ledger)) node.verify_emotion.receipts_ledger = [];

  const actionType = (actionInfo && actionInfo.action) || (originSource.includes('create') || originSource.includes('upload') || originSource.includes('split') ? 'create' : (originSource.includes('delete') ? 'delete' : 'update'));
  const receiptId = 'rcpt-' + Date.now().toString(36) + '-' + Math.random().toString(36).substring(2, 6);
  const title = (node.human_layer && node.human_layer.summary) || node.id || 'Card';
  const summary = (actionInfo && actionInfo.summary) || `[${actionType.toUpperCase()}] ${title}`;
  let safeSnap = null;
  if (actionInfo && actionInfo.prevSnapshot) {
    safeSnap = JSON.parse(JSON.stringify(actionInfo.prevSnapshot));
    if (safeSnap.verify_emotion) safeSnap.verify_emotion.receipts_ledger = [];
    delete safeSnap.chat_history;
    delete safeSnap.last_split_undo;
  }

  const receipt = {
    receiptId,
    ts: now,
    userId,
    displayName,
    action: actionType,
    summary,
    nodeId: node.id,
    nodeTitle: title,
    prevSnapshot: safeSnap
  };

  node.verify_emotion.receipts_ledger.push(receipt);
  if (node.verify_emotion.receipts_ledger.length > 20) node.verify_emotion.receipts_ledger.shift();

  if (!Array.isArray(state.global_audit_ledger)) state.global_audit_ledger = [];
  state.global_audit_ledger.unshift({
    ...receipt,
    projectId: node.project_id || state.active_project_id
  });
  if (state.global_audit_ledger.length > 80) state.global_audit_ledger.pop();
  try {
    localStorage.setItem('exocortex_audit_ledger', JSON.stringify(state.global_audit_ledger.slice(0, 40)));
  } catch (_) {}

  renderAuditLedgerPanel();
}

function ensureV32NodeFields(node) {
  if (!node) return;
  if (!node.human_layer) node.human_layer = {};
  if (!node.ai_layer) node.ai_layer = {};
  if (!Array.isArray(node.ai_layer.edges)) node.ai_layer.edges = [];

  const nid = node.node_id || node.id;
  node.id = nid;
  node.node_id = nid;
  if (!node.project_id) node.project_id = state.active_project_id || 'Auto_Pitcher';
  if (!node.node_type) {
    node.node_type = node.type === 'function' || node.type === 'sheet_table' ? 'code_unit' : (node.type || 'task');
  }
  if (!node.room_cluster) node.room_cluster = node.room || node.ai_layer.room_cluster || 'Unclustered';
  node.room = node.room_cluster;
  node.ai_layer.room_cluster = node.room_cluster;
  if (!Array.isArray(node.env_lock)) node.env_lock = ['Node.js >= 20', 'Chrome Local'];

  if (!node.sync_meta || typeof node.sync_meta !== 'object') {
    node.sync_meta = {
      updated_at: new Date().toISOString(),
      device_id: state.device_id || 'pc',
      origin_source: 'human_node_inspector',
      conflict_copy: null
    };
  }
  if (!node.sync_meta.updated_at) node.sync_meta.updated_at = new Date().toISOString();
  if (!node.sync_meta.device_id) node.sync_meta.device_id = 'pc';
  if (node.sync_meta.conflict_copy === undefined) node.sync_meta.conflict_copy = null;

  const _rawVerbatimSeed = String(
    (node.raw_immutable && typeof node.raw_immutable === 'object' && (node.raw_immutable.text !== undefined || node.raw_immutable.raw_text !== undefined))
      ? (node.raw_immutable.text !== undefined ? node.raw_immutable.text : node.raw_immutable.raw_text)
      : (typeof node.raw_immutable === 'string' && node.raw_immutable)
        ? node.raw_immutable
        : (node.human_layer.raw_notes || node.ai_layer.code_snippet || node.human_layer.summary || '')
  );
  const _rawSource = (node.raw_immutable && typeof node.raw_immutable === 'object' && (node.raw_immutable.source || node.raw_immutable.source_artifact))
    ? (node.raw_immutable.source || node.raw_immutable.source_artifact)
    : (node.ai_layer.source_pointer || 'Local Input');
  const _rawTimestamp = (node.raw_immutable && typeof node.raw_immutable === 'object' && node.raw_immutable.timestamp)
    ? node.raw_immutable.timestamp
    : (node.sync_meta.updated_at || new Date().toISOString());
  if (!node.raw_immutable || typeof node.raw_immutable !== 'object') {
    node.raw_immutable = Object.freeze({
      text: _rawVerbatimSeed,
      raw_text: _rawVerbatimSeed,
      source: _rawSource,
      source_artifact: _rawSource,
      timestamp: _rawTimestamp,
      content_hash: sha256Sync(_rawVerbatimSeed)
    });
  } else if (!Object.isFrozen(node.raw_immutable)) {
    if (node.raw_immutable.text === undefined) node.raw_immutable.text = _rawVerbatimSeed;
    if (node.raw_immutable.raw_text === undefined) node.raw_immutable.raw_text = node.raw_immutable.text;
    if (!node.raw_immutable.source) node.raw_immutable.source = _rawSource;
    if (!node.raw_immutable.source_artifact) node.raw_immutable.source_artifact = node.raw_immutable.source;
    if (!node.raw_immutable.timestamp) node.raw_immutable.timestamp = _rawTimestamp;
    if (!node.raw_immutable.content_hash) node.raw_immutable.content_hash = sha256Sync(node.raw_immutable.raw_text);
    Object.freeze(node.raw_immutable);
  }
  if (typeof node.is_goal !== 'boolean') {
    const _goalTitle = String(node.human_layer.summary || node.title || node.human_layer.raw_notes || '').trim();
    const _goalRaw = String(node.human_layer.raw_notes || '').trim();
    const _goalRe = /^(?:#{1,6}\s*)?(?:goal|major\s+goal|sub-?goal|objective|milestone)\b/i;
    node.is_goal = _goalRe.test(_goalTitle) || _goalRe.test(_goalRaw);
  }
  if (!node.goal_ref) node.goal_ref = node.room_cluster || 'General';
  if (node.parent_goal_id === undefined) node.parent_goal_id = null;
  if (typeof node.is_ephemeral_focus !== 'boolean') {
    node.is_ephemeral_focus = String(node.id || '').startsWith('temp-focus-');
  }
  if (node.ephemeral_target_id === undefined) node.ephemeral_target_id = null;

  const _hasDriftInTrace = Array.isArray(node.state_trace) && node.state_trace.some(t => t && t.drift === true);
  const _hasOpenIssues = (Array.isArray(node.projected_issues) && node.projected_issues.length > 0) || Boolean(node.conflict_reason);
  const _hasAnsweredQuestionState = Boolean(
    node.resolved === true ||
    node.question_answered === true ||
    (node.lifecycle_state === 'VERIFIED_DONE' && !_hasDriftInTrace && !_hasOpenIssues) ||
    (node.verify_emotion && node.verify_emotion.status === 'PASS' && !_hasDriftInTrace && !_hasOpenIssues)
  );
  if (_hasAnsweredQuestionState || isAutoPlaceholderQuestion(node.question)) {
    node.question = '';
    node.active_question = '';
  } else if (node.question === undefined || node.question === null) {
    node.question = '';
  }
  if (node.ai_explanation === undefined) node.ai_explanation = node.human_layer.raw_notes || '';
  if (node.human_notes === undefined) node.human_notes = '';
  if (!Array.isArray(node.projected_issues)) node.projected_issues = [];
  if (node.human_answer === undefined) node.human_answer = '';
  if (node.ai_response === undefined) node.ai_response = '';
  if (node.pseudocode === undefined) node.pseudocode = '';
  if (node.suggested_fix === undefined) node.suggested_fix = '';
  if (node.focus_count === undefined) node.focus_count = 0;
  if (node.last_focused_at === undefined) node.last_focused_at = Date.now() - 48 * 3600000;

  if (!node.cognitive || typeof node.cognitive !== 'object') node.cognitive = {};
  node.cognitive.title = node.cognitive.title || node.human_layer.summary || 'Untitled Node';
  node.cognitive.active_question = _hasAnsweredQuestionState ? '' : (node.question || '');
  if (!Array.isArray(node.cognitive.human_intent_notes)) {
    node.cognitive.human_intent_notes = node.human_notes ? node.human_notes.split(/\n+/).filter(Boolean) : [];
  }
  node.cognitive.ai_understanding = node.ai_explanation;
  if (node.cognitive.intent_narrative === undefined) node.cognitive.intent_narrative = node.human_layer.raw_notes || '';

  if (!node.topology || typeof node.topology !== 'object') node.topology = {};
  if (!Array.isArray(node.topology.inputs_from)) node.topology.inputs_from = node.raw_parent_id ? [node.raw_parent_id] : [];
  if (!Array.isArray(node.topology.outputs_to)) node.topology.outputs_to = (node.ai_layer.edges || []).slice();
  if (!Array.isArray(node.topology.human_bridges)) node.topology.human_bridges = [];
  if (!Array.isArray(node.topology.disjoint_locks)) node.topology.disjoint_locks = Array.isArray(node.topology.banned_pairs) ? node.topology.banned_pairs.slice() : [];
  node.topology.banned_pairs = node.topology.disjoint_locks;
  if (node.topology.cluster_id === undefined) node.topology.cluster_id = null;
  if (node.topology.stale_flag === undefined) node.topology.stale_flag = false;

  if (!node.verify_emotion || typeof node.verify_emotion !== 'object') node.verify_emotion = {};
  if (!node.verify_emotion.sandbox_type) node.verify_emotion.sandbox_type = window.location.protocol === 'file:' ? 'web_worker' : 'node_local';
  if (!Array.isArray(node.verify_emotion.locked_assertions)) node.verify_emotion.locked_assertions = [];
  if (!node.verify_emotion.status) node.verify_emotion.status = 'NEEDS_HUMAN';
  if (node.verify_emotion.proof_output === undefined) node.verify_emotion.proof_output = '';
  if (node.verify_emotion.retry_count === undefined) node.verify_emotion.retry_count = 0;
  if (node.verify_emotion.urgency === undefined) node.verify_emotion.urgency = node.ai_layer.foreground_urgency || 1;
  if (_hasAnsweredQuestionState) {
    node.verify_emotion.urgency_score = 1.0;
  } else if (typeof node.verify_emotion.urgency_score !== 'number') {
    node.verify_emotion.urgency_score = Number(node.urgency || node.aiUrgencyScore || node.verify_emotion.urgency || 1);
  }
  if (!Array.isArray(node.verify_emotion.receipts_ledger)) node.verify_emotion.receipts_ledger = [];

  node.deferred = Boolean(node.deferred || node.skipped);
  node.skipped = node.deferred;
  node.deferredAt = node.deferred ? (node.deferredAt || node.skippedAt || new Date().toISOString()) : null;
  node.skippedAt = node.deferredAt;
  if (typeof node.loop_cooldown_steps !== 'number') node.loop_cooldown_steps = 0;
  node.was_in_cycle = Boolean(node.was_in_cycle);
  if (!node.topology.connector_relatedness || typeof node.topology.connector_relatedness !== 'object') {
    node.topology.connector_relatedness = {};
  }
  if (!node.topology.relatedness_scores || typeof node.topology.relatedness_scores !== 'object') {
    node.topology.relatedness_scores = node.topology.connector_relatedness;
  }

  // V3.6 Tri-Modal Node Schema: Human Text <-> AI Logic (Canonical Middle Bridge) <-> Lean Code
  if (!node.tri_modal || typeof node.tri_modal !== 'object') node.tri_modal = {};
  if (node.tri_modal.human_text === undefined) {
    node.tri_modal.human_text = node.human_notes || node.human_layer.raw_notes || '';
  }
  if (node.tri_modal.ai_logic === undefined) {
    node.tri_modal.ai_logic = node.ai_explanation || node.cognitive.ai_understanding || '';
  }
  if (node.tri_modal.lean_code === undefined) {
    node.tri_modal.lean_code = node.lean_code || '';
  }
  if (!['verified', 'draft', 'na', 'ai_logic_contradicts', 'lean_logic_fail'].includes(node.tri_modal.lean_status)) {
    node.tri_modal.lean_status = node.tri_modal.lean_code && node.tri_modal.lean_code.trim() ? 'draft' : 'na';
  }
  if (!node.tri_modal.last_sync_dir) node.tri_modal.last_sync_dir = 'init';

  // V3.6 Space Chart Node canonical fields
  if (node.human_logic === undefined) {
    node.human_logic = String(node.tri_modal.human_text || node.human_notes || node.human_layer.raw_notes || '');
  }
  if (node.ai_logic === undefined) {
    node.ai_logic = String(node.tri_modal.ai_logic || node.ai_explanation || node.cognitive.ai_understanding || '');
  }
  if (!node.lean_check || typeof node.lean_check !== 'object') {
    const ls = node.tri_modal.lean_status;
    node.lean_check = {
      status: ls === 'verified' ? 'VERIFIED' : ((ls === 'lean_logic_fail' || ls === 'ai_logic_contradicts') ? 'FAILED' : 'UNCHECKED'),
      errors: [],
      symbols: []
    };
  } else {
    if (!['VERIFIED', 'FAILED', 'UNCHECKED'].includes(node.lean_check.status)) {
      node.lean_check.status = 'UNCHECKED';
    }
    if (!Array.isArray(node.lean_check.errors)) node.lean_check.errors = [];
    if (!Array.isArray(node.lean_check.symbols)) node.lean_check.symbols = [];
  }
  if (!node.coords_2d || typeof node.coords_2d !== 'object' || typeof node.coords_2d.x !== 'number' || typeof node.coords_2d.y !== 'number') {
    const sx = (node.human_layer && node.human_layer.spatial_pos && typeof node.human_layer.spatial_pos.x === 'number') ? node.human_layer.spatial_pos.x : 300;
    const sy = (node.human_layer && node.human_layer.spatial_pos && typeof node.human_layer.spatial_pos.y === 'number') ? node.human_layer.spatial_pos.y : 300;
    const sz = (node.human_layer && node.human_layer.spatial_pos && typeof node.human_layer.spatial_pos.z === 'number') ? node.human_layer.spatial_pos.z : 0;
    node.coords_2d = { x: sx, y: sy, z: sz };
  }
  if (typeof node.coords_2d.z !== 'number') {
    node.coords_2d.z = (node.human_layer && node.human_layer.spatial_pos && typeof node.human_layer.spatial_pos.z === 'number') ? node.human_layer.spatial_pos.z : 0;
  }
  if (!node.coords_3d || typeof node.coords_3d !== 'object') {
    node.coords_3d = { x: node.coords_2d.x, y: node.coords_2d.y, z: node.coords_2d.z };
  }
  if (!Array.isArray(node.span_3d) || node.span_3d.length !== 3) {
    const nx = Number(node.coords_2d.x || 0);
    const ny = Number(node.coords_2d.y || 0);
    const nz = Number(node.coords_2d.z || 0);
    node.span_3d = [[nx, nx + 180], [ny, ny + 96], [nz, nz]];
  }
  if (!Array.isArray(node.room_memberships)) {
    node.room_memberships = node.room_cluster
      ? [{ room_id: String(node.room_cluster), relevance_score: 1, role_in_room: node.is_goal ? 'goal_anchor' : 'member', layer_z: Number(node.coords_2d.z || 0) }]
      : [];
  }
  if (node.raw_immutable && typeof node.raw_immutable === 'object' && !Object.isFrozen(node.raw_immutable)) {
    if (!node.raw_immutable.text && node.raw_immutable.raw_text) node.raw_immutable.text = node.raw_immutable.raw_text;
    if (!node.raw_immutable.raw_text && node.raw_immutable.text) node.raw_immutable.raw_text = node.raw_immutable.text;
    try { Object.freeze(node.raw_immutable); } catch (_) {}
  }
  if (typeof isPlainIdeaNode === 'function' && isPlainIdeaNode(node)) {
    stripPlainIdeaUrgency(node);
  }

  if (!Array.isArray(node.approvedRules)) node.approvedRules = [];
  if (!node.aiUrgency || typeof node.aiUrgency !== 'object') {
    const baseScore = typeof node.aiUrgencyScore === 'number' ? node.aiUrgencyScore : (node.ai_layer.foreground_urgency === 3 ? 8 : (node.ai_layer.foreground_urgency === 2 ? 5 : 2));
    node.aiUrgency = {
      score: Math.max(1, Math.min(10, Math.round(baseScore))),
      reason: 'Initial default priority',
      updatedAt: new Date().toISOString(),
      source: 'default'
    };
  }

  if (!node.docMemoryRef || typeof node.docMemoryRef !== 'object') {
    node.docMemoryRef = parseSourcePointerToDocRef(node);
  } else {
    const fallbackRef = parseSourcePointerToDocRef(node);
    if (!node.docMemoryRef.docId) node.docMemoryRef.docId = fallbackRef.docId;
    if (!node.docMemoryRef.sectionId) node.docMemoryRef.sectionId = fallbackRef.sectionId;
    if (!node.docMemoryRef.sectionTitle) node.docMemoryRef.sectionTitle = node.human_layer.summary || node.id;
    if (node.docMemoryRef.startOffset === undefined) node.docMemoryRef.startOffset = null;
    if (node.docMemoryRef.endOffset === undefined) node.docMemoryRef.endOffset = null;
    if (!node.docMemoryRef.pointerLabel) node.docMemoryRef.pointerLabel = fallbackRef.pointerLabel;
  }
  if (!Array.isArray(node.logicalLinks)) node.logicalLinks = [];
  if (!node.webLayout || typeof node.webLayout !== 'object') {
    const sx = (node.human_layer && node.human_layer.spatial_pos && typeof node.human_layer.spatial_pos.x === 'number') ? node.human_layer.spatial_pos.x : 300;
    const sy = (node.human_layer && node.human_layer.spatial_pos && typeof node.human_layer.spatial_pos.y === 'number') ? node.human_layer.spatial_pos.y : 300;
    node.webLayout = {
      x: sx,
      y: sy,
      vx: 0,
      vy: 0,
      hopDistance: Infinity,
      connectionCount: 0,
      focusEmotionCoupling: 0,
      pinnedByAi: false
    };
  }

  // V3.6 NODE_KNOWLEDGE_RECORD canonical fields
  node.title = String(node.title || node.human_layer.summary || node.cognitive.title || node.id);
  node.human_layer.summary = node.human_layer.summary || node.title;
  node.cognitive.title = node.cognitive.title || node.title;
  node.contents = String(
    node.contents !== undefined && node.contents !== ''
      ? node.contents
      : (node.human_notes || node.human_layer.raw_notes || node.ai_explanation || '')
  );

  const usesList = Array.from(new Set([
    ...(Array.isArray(node.connectors && node.connectors.uses) ? node.connectors.uses : []),
    ...(Array.isArray(node.topology && node.topology.outputs_to) ? node.topology.outputs_to : []),
    ...(Array.isArray(node.ai_layer && node.ai_layer.edges) ? node.ai_layer.edges : [])
  ].filter(eid => eid && eid !== node.id)));
  const usedByList = Array.from(new Set([
    ...(Array.isArray(node.connectors && node.connectors.used_by) ? node.connectors.used_by : []),
    ...(Array.isArray(node.topology && node.topology.inputs_from) ? node.topology.inputs_from : [])
  ].filter(eid => eid && eid !== node.id)));
  const closenessScores = (node.connectors && node.connectors.closeness_scores && typeof node.connectors.closeness_scores === 'object')
    ? node.connectors.closeness_scores
    : node.topology.connector_relatedness;
  node.connectors = {
    uses: usesList,
    used_by: usedByList,
    closeness_scores: closenessScores
  };
  node.topology.outputs_to = usesList.slice();
  node.topology.inputs_from = usedByList.slice();
  node.topology.connector_relatedness = closenessScores;
  node.topology.relatedness_scores = closenessScores;

  if (!node.story_meaning || typeof node.story_meaning !== 'object') node.story_meaning = {};
  if (!node.story_meaning.plain_meaning) {
    node.story_meaning.plain_meaning = String(
      node.ai_explanation || node.human_layer.raw_notes || `${humanizeSymbolName(node.title)} handles its step in ${node.room}.`
    ).slice(0, 420);
  }
  if (!node.story_meaning.why_belongs) {
    node.story_meaning.why_belongs = `Belongs in "${node.room}" — connects ${usedByList.length} incoming input(s) to ${usesList.length} downstream step(s).`;
  }
  if (!node.story_meaning.logic_flow) {
    node.story_meaning.logic_flow = String(
      node.pseudocode || node.tri_modal.ai_logic || node.ai_explanation || node.contents || ''
    ).slice(0, 420);
  }
  if (!Array.isArray(node.story_meaning.related_topics) || !node.story_meaning.related_topics.length) {
    node.story_meaning.related_topics = [node.room].filter(Boolean);
  }

  if (!node.ai_reasoning || typeof node.ai_reasoning !== 'object') node.ai_reasoning = {};
  if (typeof node.ai_reasoning.last_thought !== 'string') node.ai_reasoning.last_thought = '';
  if (!Array.isArray(node.ai_reasoning.planned_actions)) node.ai_reasoning.planned_actions = [];
  if (!Array.isArray(node.ai_reasoning.execution_log)) node.ai_reasoning.execution_log = [];

  // V3.6 §6 & §7 Logic-Proofing Fields: lifecycle state machine, staged ingestion-to-code, fan-out mute, question_type, emotion_breakdown, state_trace
  const validLifecycle = ['RAW_INTAKE', 'ACTIVE_PROOFING', 'STAGED_CO_THOUGHT', 'VERIFIED_DONE'];
  if (!validLifecycle.includes(node.lifecycle_state)) {
    if (_hasAnsweredQuestionState) {
      node.lifecycle_state = 'VERIFIED_DONE';
    } else if (node.stage_state === 'STAGED_CO_THOUGHT' || node.sub_state === 'CO_THINKING_PAUSE') {
      node.lifecycle_state = 'STAGED_CO_THOUGHT';
    } else if ((node.chat_history && node.chat_history.length > 0) || (node.human_notes && node.human_notes.trim()) || (node.projected_issues && node.projected_issues.length > 0)) {
      node.lifecycle_state = 'ACTIVE_PROOFING';
    } else {
      node.lifecycle_state = 'RAW_INTAKE';
    }
  }
  const validSubStates = ['CHECKING', 'BLOCKED', 'CO_THINKING_PAUSE', 'HEALTHY'];
  if (!validSubStates.includes(node.sub_state)) {
    const isBlk = ['broken', 'spec_conflict'].includes(node.ai_layer?.status) || ['FAIL', 'DEVICE_CONFLICT', 'ENV_BLOCKER'].includes(node.verify_emotion?.status);
    node.sub_state = _hasAnsweredQuestionState ? 'HEALTHY' : (isBlk ? 'BLOCKED' : 'CHECKING');
  }
  const validStageStates = ['RAW_INTAKE', 'STAGED_CO_THOUGHT', 'COMMITTED_CODE'];
  if (!validStageStates.includes(node.stage_state)) {
    if (_hasAnsweredQuestionState || node.lifecycle_state === 'VERIFIED_DONE') {
      node.stage_state = 'COMMITTED_CODE';
    } else if (node.sub_state === 'CO_THINKING_PAUSE' || node.lifecycle_state === 'STAGED_CO_THOUGHT' || Boolean(node.lean_locked)) {
      node.stage_state = 'STAGED_CO_THOUGHT';
    } else {
      node.stage_state = 'RAW_INTAKE';
    }
  }
  if (typeof node.lean_locked !== 'boolean') {
    node.lean_locked = Boolean(node.stage_state === 'STAGED_CO_THOUGHT' || node.sub_state === 'CO_THINKING_PAUSE');
  }
  if (!node.micro_summary || typeof node.micro_summary !== 'object') {
    const fnName = node.human_layer?.summary || node.title || node.id;
    const ptr = node.ai_layer?.source_pointer || node.raw_immutable?.source_artifact || 'Local Input';
    node.micro_summary = {
      ai_goal: String(node.ai_explanation || node.story_meaning?.plain_meaning || '').slice(0, 140),
      built_to_do: String(node.human_layer?.raw_notes || node.contents || '').slice(0, 140),
      inputs_outputs: `${usedByList.length} in / ${usesList.length} out`,
      fn_code_pointer: `${ptr} · ${fnName}()`
    };
  }
  node.fan_out_muted = Boolean(node.fan_out_muted);
  if (!['BLOCKER', 'PREF'].includes(node.question_type)) {
    const isHardBlk = ['broken', 'spec_conflict'].includes(node.ai_layer?.status) ||
      ['FAIL', 'DEVICE_CONFLICT', 'ENV_BLOCKER'].includes(node.verify_emotion?.status) ||
      (Array.isArray(node.contradicts_ids) && node.contradicts_ids.length > 0) ||
      (Array.isArray(node.projected_issues) && node.projected_issues.some(iss => /contradict|missing.*(key|env|token)|fail|error|conflict/i.test(String(iss))));
    node.question_type = isHardBlk ? 'BLOCKER' : 'PREF';
  }
  if (!Array.isArray(node.state_trace)) node.state_trace = [];
  if (!node.emotion_breakdown || typeof node.emotion_breakdown !== 'object') {
    node.emotion_breakdown = {
      score: Number(node.urgency || node.verify_emotion?.urgency_score || 1),
      tier: 'LOW',
      drivers: [],
      connection_story: '',
      resolution_paths: [],
      fan_out_muted: node.fan_out_muted
    };
  }
  if (typeof ensureV36SettledNodeFields === 'function') {
    ensureV36SettledNodeFields(node);
  }
}

function parseSourcePointerToDocRef(node) {
  const ptr = String((node && node.ai_layer && node.ai_layer.source_pointer) || (node && node.raw_immutable && node.raw_immutable.source_artifact) || '').trim();
  const title = (node && node.human_layer && node.human_layer.summary) || (node && node.id) || 'Section';
  const room = (node && node.ai_layer && node.ai_layer.room_cluster) || 'General';
  const lineMatch = ptr.match(/^(.+?):(\d+)(?:-(\d+))?$/);
  if (lineMatch) {
    const docId = lineMatch[1].trim();
    const startOffset = parseInt(lineMatch[2], 10);
    const endOffset = lineMatch[3] ? parseInt(lineMatch[3], 10) : startOffset;
    const shortDoc = docId.split(/[\\/]/).pop();
    const slug = `${docId}-${startOffset}-${endOffset}`.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    return {
      docId,
      sectionId: `sec-${slug}`,
      sectionTitle: `${room} · ${title}`,
      startOffset: Number.isFinite(startOffset) ? startOffset : null,
      endOffset: Number.isFinite(endOffset) ? endOffset : null,
      pointerLabel: `📄 ${shortDoc} §${startOffset}${endOffset !== startOffset ? '-' + endOffset : ''}`
    };
  }
  const docId = ptr || `project:${(node && node.project_id) || 'Auto_Pitcher'}:${room}`;
  const shortDoc = docId.replace(/^File:/i, '').split(/[\\/]/).pop();
  const safeSec = `${docId}-${(node && node.id) || 'node'}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 64);
  return {
    docId,
    sectionId: `sec-${safeSec}`,
    sectionTitle: `${room} · ${title}`,
    startOffset: null,
    endOffset: null,
    pointerLabel: `📄 ${shortDoc.slice(0, 22)}`
  };
}

function indexDocumentMemorySections(nodesList = state.nodes) {
  const list = Array.isArray(nodesList) ? nodesList : [];
  const byId = new Map();
  const byDoc = new Map();

  list.forEach(n => {
    if (!n || !n.id) return;
    byId.set(n.id, n);
    if (!n.docMemoryRef) n.docMemoryRef = parseSourcePointerToDocRef(n);
    const docId = n.docMemoryRef.docId || 'default';
    const projKey = `${n.project_id || 'Auto_Pitcher'}::${docId}`;
    if (!byDoc.has(projKey)) byDoc.set(projKey, []);
    byDoc.get(projKey).push(n);
  });

  byDoc.forEach(group => {
    group.sort((a, b) => {
      const sa = (a.docMemoryRef && typeof a.docMemoryRef.startOffset === 'number') ? a.docMemoryRef.startOffset : Infinity;
      const sb = (b.docMemoryRef && typeof b.docMemoryRef.startOffset === 'number') ? b.docMemoryRef.startOffset : Infinity;
      if (sa !== sb) return sa - sb;
      return String(a.id).localeCompare(String(b.id));
    });
  });

  list.forEach(node => {
    if (!node || !node.id) return;
    const links = [];
    const seen = new Set();
    const pushLink = (targetId, kind) => {
      if (!targetId || targetId === node.id || isDisjointLocked(node.id, targetId)) return;
      const target = byId.get(targetId);
      if (!target) return;
      const key = `${targetId}:${kind}`;
      if (seen.has(key)) return;
      seen.add(key);
      links.push({
        targetId,
        kind,
        sectionId: target.docMemoryRef ? target.docMemoryRef.sectionId : '',
        pointerLabel: target.docMemoryRef ? target.docMemoryRef.pointerLabel : ''
      });
    };

    const rawDirect = [
      ...(Array.isArray(node.ai_layer && node.ai_layer.edges) ? node.ai_layer.edges : []),
      ...(Array.isArray(node.topology && node.topology.inputs_from) ? node.topology.inputs_from : []),
      ...(Array.isArray(node.topology && node.topology.outputs_to) ? node.topology.outputs_to : [])
    ];
    rawDirect.forEach(tid => pushLink(tid, 'direct_logical'));

    list.forEach(other => {
      if (!other || other.id === node.id) return;
      const otherEdges = (other.ai_layer && Array.isArray(other.ai_layer.edges)) ? other.ai_layer.edges : [];
      if (otherEdges.includes(node.id)) pushLink(other.id, 'direct_logical');
    });

    const docId = node.docMemoryRef && node.docMemoryRef.docId;
    const docGroup = docId ? (byDoc.get(docId) || []) : [];
    const idx = docGroup.findIndex(x => x.id === node.id);
    if (idx > 0) pushLink(docGroup[idx - 1].id, 'doc_section_up');
    if (idx >= 0 && idx < docGroup.length - 1) pushLink(docGroup[idx + 1].id, 'doc_section_down');

    node.logicalLinks = links;
  });
}

function ensureV29NodeFields(node) {
  return ensureV32NodeFields(node);
}

function isPureDelimiterNoiseText(text) {
  const s = String(text || '').replace(/^(?:Focus|Goal|Title|Rank)\s*:\s*/i, '').trim();
  return !s || /^[=\-_*~#]{3,}$/.test(s);
}

function isPureDelimiterNoiseNode(node) {
  if (!node || typeof node !== 'object') return false;
  const sum = node.human_layer?.summary || node.title || '';
  const raw = node.human_layer?.raw_notes || node.contents || '';
  return isPureDelimiterNoiseText(sum) && isPureDelimiterNoiseText(raw);
}

function ensureAllNodesV32() {
  (state.nodes || []).forEach(n => {
    if (isPureDelimiterNoiseNode(n)) {
      n.archived = true;
    }
    ensureV32NodeFields(n);
  });
  const activeId = state.sticky_focus?.node_id || state.active_focus || state.activeFocusNodeId;
  const activeNode = activeId ? (state.nodes || []).find(n => n && n.id === activeId) : null;
  if (activeNode && isPureDelimiterNoiseNode(activeNode)) {
    const fallback = (state.nodes || []).find(n => n && !n.archived && !isPureDelimiterNoiseNode(n) && (!n.project_id || n.project_id === state.active_project_id));
    if (fallback) {
      state.active_focus = fallback.id;
      state.activeFocusNodeId = fallback.id;
      state.focusNodeId = fallback.id;
      if (state.sticky_focus) state.sticky_focus.node_id = fallback.id;
    }
  }
  indexDocumentMemorySections(state.nodes);
  if (state.activeFocusNodeId || state.active_focus) {
    computeFocusLogicalScope(state.activeFocusNodeId || state.active_focus);
  }
}

function ensureAllNodesV29() {
  ensureAllNodesV32();
}

// Predictive Urgency & Blind-Spot Engine (Structural Importance + Neglect/Decay)
function evaluatePredictiveBlindSpots() {
  const now = Date.now();
  (state.nodes || []).forEach(node => {
    ensureV29NodeFields(node);
    const degree = (node.ai_layer.edges || []).length;
    const textSig = `${node.human_layer.summary || ''} ${node.ai_layer.code_snippet || ''} ${node.ai_explanation || ''}`;
    const touchesCritical = /CH_DISPATCH_BOARDS|Active_Drivers|Staging_Negotiations|processOwnerOperator|formatAsCleanTables|Webhook|setValues/i.test(textSig);
    const structural = Math.min(10, 1 + degree * 1.5 + (touchesCritical ? 3 : 0));

    const hoursUnfocused = node.last_focused_at ? Math.max(0, (now - node.last_focused_at) / 3600000) : 48;
    const unreviewedPenalty = !(node.human_notes && node.human_notes.trim()) ? 3 : 0;
    const zeroFocusPenalty = (node.focus_count || 0) === 0 ? 2 : 0;
    const neglect = Math.min(10, Math.round((hoursUnfocused / 12) + unreviewedPenalty + zeroFocusPenalty));
    const rawSpot = structural * 0.6 + neglect * 0.4 + (Number(node.emotion_delta) || 0);
    const blindSpot = Number(Math.max(1, Math.min(10, rawSpot)).toFixed(1));

    node.structural_importance = structural;
    if (node.resolved === true || node.verify_emotion?.status === 'PASS') {
      node.neglect_score = 0;
      node.blind_spot_score = 1;
      node.ai_layer.foreground_urgency = 1;
      node.predicted_risk_reason = '';
      return;
    }
    node.neglect_score = neglect;
    node.blind_spot_score = blindSpot;

    if (blindSpot >= 6.5) {
      node.ai_layer.foreground_urgency = 3;
      node.predicted_risk_reason = `High-importance (${degree} links${touchesCritical ? ', critical data' : ''}) unreviewed (${Math.round(hoursUnfocused)}h untouched)`;
    } else if (blindSpot >= 4.2) {
      if (node.ai_layer.foreground_urgency < 2) node.ai_layer.foreground_urgency = 2;
      node.predicted_risk_reason = `Moderate blind-spot score (${blindSpot}/10) — add human verification notes`;
    } else {
      node.predicted_risk_reason = '';
    }
  });
}

function proposeNodeAction({ type, targetNodeId, proposedValue = '', reason = '' }) {
  if (!type || !targetNodeId) return null;
  if (!Array.isArray(state.pendingProposals)) state.pendingProposals = [];
  const existing = state.pendingProposals.find(p => p.status === 'pending' && p.type === type && p.targetNodeId === targetNodeId);
  if (existing) {
    existing.proposedValue = proposedValue;
    existing.reason = reason;
    return existing;
  }
  const proposal = {
    id: 'prop-' + Math.random().toString(36).substring(2, 9),
    type,
    targetNodeId,
    proposedValue: String(proposedValue || ''),
    reason: String(reason || ''),
    status: 'pending'
  };
  state.pendingProposals.push(proposal);
  if (type === 'focus_shift') {
    state.suggestedFocusNodeId = targetNodeId;
  }
  return proposal;
}

function acceptFocusShiftPrompt() {
  const prompt = state.pendingFocusShiftPrompt;
  if (!prompt || !prompt.toId) return;
  state.pendingFocusShiftPrompt = null;
  selectFocus(prompt.toId, { mode: 'approved_shift', reason: prompt.reason || 'User accepted focus shift' });
}

function dismissFocusShiftPrompt() {
  state.pendingFocusShiftPrompt = null;
  renderFocusShiftBanner();
}

function renderFocusShiftBanner() {
  const el = document.getElementById('focus_shift_banner');
  if (!el) return;
  const prompt = state.pendingFocusShiftPrompt;
  if (prompt && prompt.toId) {
    const cur = state.nodes.find(n => n.id === prompt.fromId);
    const curName = cur ? humanizeSymbolName(cur.human_layer?.summary || cur.id) : 'Current';
    el.style.display = 'flex';
    el.innerHTML = `<span>🎯 Focus stays on <strong>${escapeHtml(curName)}</strong>; switch to <strong>${escapeHtml(prompt.title || prompt.toId)}</strong>?</span><div style="display:flex;gap:6px;"><button type="button" class="approve-btn" onclick="acceptFocusShiftPrompt()">Switch Focus</button><button type="button" class="secondary" onclick="dismissFocusShiftPrompt()">Stay Here</button></div>`;
    return;
  }
  const tr = state.lastFocusTransition;
  if (tr && tr.toId && (Date.now() - tr.timestamp < 15000)) {
    const toNode = state.nodes.find(n => n.id === tr.toId);
    const toName = toNode ? humanizeSymbolName(toNode.human_layer?.summary || toNode.id) : tr.toId;
    const undoHtml = state.lastDeletedNodeSnapshot
      ? `<button type="button" class="secondary" onclick="restoreLastDeletedNode()">↩ Undo Delete (${escapeHtml(humanizeSymbolName(state.lastDeletedNodeSnapshot.human_layer?.summary || state.lastDeletedNodeSnapshot.id))})</button>`
      : '';
    el.style.display = 'flex';
    el.innerHTML = `<span style="font-size:0.72rem;color:var(--text-muted);">📍 Focus → <strong>${escapeHtml(toName)}</strong> (${escapeHtml(tr.mode)}${tr.reason ? ': ' + escapeHtml(tr.reason) : ''})</span>${undoHtml}`;
    return;
  }
  if (state.lastDeletedNodeSnapshot) {
    el.style.display = 'flex';
    el.innerHTML = `<span style="font-size:0.72rem;color:var(--text-muted);">🗑️ Removed "${escapeHtml(humanizeSymbolName(state.lastDeletedNodeSnapshot.human_layer?.summary || state.lastDeletedNodeSnapshot.id))}" safely (neighbor rules preserved).</span><button type="button" class="secondary" onclick="restoreLastDeletedNode()">↩ Restore Card</button>`;
    return;
  }
  el.style.display = 'none';
  el.innerHTML = '';
}

function findEquivalentNodeInRoom(summary, roomCluster, originActionId) {
  const norm = String(summary || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const projNodes = getProjectNodes();
  return projNodes.find(n => {
    if (originActionId && n.originActionId === originActionId) return true;
    const nNorm = String(n.human_layer?.summary || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (!norm || !nNorm) return false;
    const sameRoom = !roomCluster || (n.ai_layer?.room_cluster || '') === roomCluster;
    return sameRoom && (nNorm === norm || (norm.length > 12 && (nNorm.includes(norm) || norm.includes(nNorm))));
  }) || null;
}

async function approveProposal(proposalId) {
  const prop = (state.pendingProposals || []).find(p => p.id === proposalId);
  if (!prop || prop.status !== 'pending') return;
  prop.status = 'approved';

  if (prop.isConsoleProposal && isConsoleBridgeEnabled() && state.console_state) {
    if (state.server_online && !(typeof isHostedOnFirebase === 'function' && isHostedOnFirebase())) {
      const res = await consoleServerFetch('/api/console/controller', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'resolve_proposal', proposal_id: prop.consoleProposalId, decision: 'approved' })
      }).then(r => r.json()).catch(() => null);
      if (res && res.state) saveLocalConsoleStateBridge(res.state);
    } else {
      window.ExocortexEngine.resolveProposal(state.console_state, prop.consoleProposalId, 'approved');
      saveLocalConsoleStateBridge(state.console_state);
    }
    projectConsoleStateToVisualNodes(state.console_state);
    await syncState();
    renderAll();
    return;
  }

  const node = state.nodes.find(n => n.id === prop.targetNodeId);
  if (prop.type === 'rename' && node && prop.proposedValue.trim()) {
    ensureV32NodeFields(node);
    node.human_layer.summary = prop.proposedValue.trim();
    if (node.cognitive) node.cognitive.title = prop.proposedValue.trim();
    touchNodeSyncMeta(node, 'human_proposal_approve');
  } else if (prop.type === 'delete' && node) {
    markNodeDeletedId(node.id);
    state.nodes = state.nodes.filter(n => n.id !== node.id);
    if (state.active_focus === node.id) state.active_focus = null;
    if (state.activeFocusNodeId === node.id) state.activeFocusNodeId = null;
    if (state.zone_pinned_id === node.id) state.zone_pinned_id = null;
  } else if (prop.type === 'focus_shift' && node) {
    state.suggestedFocusNodeId = null;
    selectFocus(node.id, { mode: 'approved_shift', reason: prop.reason || 'Approved focus shift proposal' });
    return;
  }

  syncState();
  renderAll();
}

async function declineProposal(proposalId) {
  const prop = (state.pendingProposals || []).find(p => p.id === proposalId);
  if (!prop || prop.status !== 'pending') return;
  prop.status = 'declined';
  if (prop.isConsoleProposal && isConsoleBridgeEnabled() && state.console_state) {
    if (state.server_online && !(typeof isHostedOnFirebase === 'function' && isHostedOnFirebase())) {
      const res = await consoleServerFetch('/api/console/controller', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'resolve_proposal', proposal_id: prop.consoleProposalId, decision: 'declined' })
      }).then(r => r.json()).catch(() => null);
      if (res && res.state) saveLocalConsoleStateBridge(res.state);
    } else {
      window.ExocortexEngine.resolveProposal(state.console_state, prop.consoleProposalId, 'declined');
      saveLocalConsoleStateBridge(state.console_state);
    }
    projectConsoleStateToVisualNodes(state.console_state);
    await syncState();
    renderAll();
    return;
  }
  if (prop.type === 'focus_shift' && state.suggestedFocusNodeId === prop.targetNodeId) {
    state.suggestedFocusNodeId = null;
  }
  syncState();
  renderAll();
}

// Render Two-Bucket Approval Layout (Focus Approval Spot vs. Designated Rooms Deferral Bucket) + Open Debate Strip
function renderStagingBar() {
  const bar = document.getElementById('staging_bar');
  const list = document.getElementById('staging_list');
  if (!bar || !list) return;

  const pendingProps = (state.pendingProposals || []).filter(p => p.status === 'pending');
  const batchInlineIds = new Set((state.active_split_batch || []).filter(b => b.status === 'pending').map(b => b.stagedId));
  const nonBatchStagedNodes = (state.staging_nodes || []).filter(n => !batchInlineIds.has(n.id));
  const pendingBridges = (state.pending_p_bridges || []).filter(b => b.status === 'pending');
  const debateItems = state.declined_debate_queue || [];
  const hasClusters = (state.merged_spec_clusters || []).length > 0;
  const hasPatches = (state.staged_patches || []).length > 0;
  const hasNodes = nonBatchStagedNodes.length > 0;

  if (!hasClusters && !hasPatches && !hasNodes && !pendingProps.length && !pendingBridges.length && !debateItems.length) {
    bar.style.display = 'none';
    return;
  }

  bar.style.display = 'block';
  const clusteredChildIds = new Set();
  (state.merged_spec_clusters || []).forEach(c => c.child_ids.forEach(cid => clusteredChildIds.add(cid)));

  const stickyFocus = typeof getStickyFocusRoomAndNode === 'function' ? getStickyFocusRoomAndNode() : { room: null, node: null };
  const focusNodeId = stickyFocus.node?.id || state.active_focus || state.activeFocusNodeId || null;
  const focusRoomName = String(stickyFocus.room?.goal_title || stickyFocus.node?.ai_layer?.room_cluster || '').trim().toLowerCase();

  const isFocusTarget = (roomName, parentOrTargetId) => {
    if (focusNodeId && parentOrTargetId && parentOrTargetId === focusNodeId) return true;
    const normRoom = String(roomName || '').trim().toLowerCase();
    return Boolean(focusRoomName && normRoom && normRoom === focusRoomName);
  };

  const renderStagedNodeCard = (node) => `
    <div class="staging-card${node.conflict_reason ? ' has-contradiction' : ''}">
      <div class="header-info">
        <span class="type-tag">${escapeHtml(node.story_kind || node.type)}</span>
        ${node.conflict_reason ? `<span class="contradiction-badge">⚠️ CONTRADICTION</span>` : ''}
        <span>Room: ${escapeHtml(node.ai_layer?.room_cluster || 'General')}</span>
      </div>
      <div class="summary-text">${escapeHtml(node.human_layer.summary)}</div>
      <div style="font-size: 0.72rem; color: var(--text-muted);">${escapeHtml(node.human_layer.raw_notes)}</div>
      ${node.conflict_reason ? `<div class="contradiction-reason-box">${escapeHtml(node.conflict_reason)}</div>` : ''}
      <div class="staging-actions" style="display:flex;gap:5px;flex-wrap:wrap;">
        <button class="approve-btn" onclick="approveStaged('${node.id}')">✓ Approve</button>
        <button class="reject-btn" onclick="rejectStaged('${node.id}')">✗ Decline (Keep Open)</button>
        ${node.raw_parent_id ? `<button class="sever-btn" onclick="HARD_SEVER_COMMAND('${node.id}', '${node.raw_parent_id}')">✂ Not Connected</button>` : ''}
      </div>
    </div>`;

  const renderPBridgeCard = (b) => `
    <div class="staging-card p-bridge-card">
      <div class="header-info">
        <span class="type-tag">🌉 P-Bridge</span>
        <span>${escapeHtml(b.sourceRoom || 'Room')} → ${escapeHtml(b.targetRoom || 'Project')}</span>
      </div>
      <div class="summary-text">${escapeHtml(b.sourceTitle || b.sourceNodeId)} ⇄ ${escapeHtml(b.targetTitle || b.targetNodeId)}</div>
      ${b.rationale ? `<div style="font-size: 0.71rem; color: var(--text-muted);">${escapeHtml(b.rationale)}</div>` : ''}
      <div class="staging-actions" style="display:flex;gap:5px;flex-wrap:wrap;">
        <button class="approve-btn" onclick="approvePBridge('${b.id}')">✓ Approve Bridge</button>
        <button class="reject-btn" onclick="declinePBridge('${b.id}')">✗ Decline (Debate)</button>
      </div>
    </div>`;

  const renderClusterCard = (c) => {
    const parent = state.nodes.find(n => n.id === c.parent_id);
    const parentLabel = parent ? humanizeSymbolName(parent.human_layer.summary) : c.parent_id;
    return `<div class="merged-spec-card">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <strong>🧩 Split Batch (${c.child_ids.length} knowledge cards)</strong>
        <span class="meta-pill">Parent: ${escapeHtml(parentLabel)}</span>
      </div>
      <div style="font-size:0.7rem;color:var(--text-color);">${escapeHtml(c.rule_summary.slice(0, 220))}...</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;">
        <button class="approve-btn" onclick="approveMergedSpec('${c.cluster_id}', { asSingleMergedCard: true })">🧩 Merge Into 1 Clean Card (${c.child_ids.length} notes)</button>
        <button class="secondary" onclick="approveMergedSpec('${c.cluster_id}')" style="font-size:0.68rem;">Keep as ${c.child_ids.length} Separate Cards</button>
      </div>
      <details class="raw-evidence-drawer">
        <summary>📜 Raw Immutable Evidence (${c.child_ids.length})</summary>
        <div style="margin-top:4px;padding:5px;background:#fff;border:1px solid #E2E8F0;border-radius:4px;white-space:pre-wrap;">${escapeHtml(c.rule_summary)}</div>
      </details>
    </div>`;
  };

  const renderPatchCard = (p) => `
    <div class="patch-stage-card">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <strong>🛡️ Staged Leaf-0 Patch (${escapeHtml(p.model_used)})</strong>
        <span class="meta-pill">${escapeHtml(p.node_title)}</span>
      </div>
      <pre class="sandbox-proof-pre">${escapeHtml(p.proposed_code.slice(0, 400))}</pre>
      <div style="font-size:0.68rem;color:#065F46;">${escapeHtml(p.proof_summary)}</div>
      <div style="display:flex;gap:6px;">
        <button class="approve-btn" onclick="commitStagedPatch('${p.patch_id}')">✓ Commit Patch (Human Gate)</button>
        <button class="reject-btn" onclick="discardStagedPatch('${p.patch_id}')">✗ Discard</button>
      </div>
    </div>`;

  const renderProposalCard = (p) => {
    const targetNode = state.nodes.find(n => n.id === p.targetNodeId);
    const targetName = targetNode ? humanizeSymbolName(targetNode.human_layer?.summary || targetNode.id) : p.targetNodeId;
    const labelMap = { rename: '✏️ Rename Node', delete: '🗑️ Delete Node', focus_shift: '🎯 Focus Shift' };
    return `<div class="staging-card">
      <div class="header-info">
        <span class="type-tag">${labelMap[p.type] || p.type}</span>
        <span>Target: ${escapeHtml(targetName)}</span>
      </div>
      ${p.proposedValue ? `<div class="summary-text">${escapeHtml(p.proposedValue)}</div>` : ''}
      ${p.reason ? `<div style="font-size: 0.7rem; color: var(--text-muted);">${escapeHtml(p.reason)}</div>` : ''}
      <div class="staging-actions" style="display:flex;gap:5px;flex-wrap:wrap;">
        <button class="approve-btn" onclick="approveProposal('${p.id}')">✓ Approve</button>
        <button class="reject-btn" onclick="declineProposal('${p.id}')">✗ Decline</button>
      </div>
    </div>`;
  };

  const focusBucketHtml = [];
  const deferredByRoom = new Map();
  const pushDeferred = (roomName, html) => {
    const key = String(roomName || 'General').trim() || 'General';
    if (!deferredByRoom.has(key)) deferredByRoom.set(key, []);
    deferredByRoom.get(key).push(html);
  };

  pendingProps.forEach(p => {
    const targetNode = state.nodes.find(n => n.id === p.targetNodeId);
    const roomName = targetNode?.ai_layer?.room_cluster || '';
    if (isFocusTarget(roomName, p.targetNodeId)) focusBucketHtml.push(renderProposalCard(p));
    else pushDeferred(roomName, renderProposalCard(p));
  });
  pendingBridges.forEach(b => {
    if (isFocusTarget(b.sourceRoom, b.sourceNodeId) || isFocusTarget(b.targetRoom, b.targetNodeId)) {
      focusBucketHtml.push(renderPBridgeCard(b));
    } else {
      pushDeferred(b.sourceRoom || 'Cross-Room', renderPBridgeCard(b));
    }
  });
  (state.merged_spec_clusters || []).forEach(c => {
    const parent = state.nodes.find(n => n.id === c.parent_id);
    const roomName = parent?.ai_layer?.room_cluster || 'General';
    if (isFocusTarget(roomName, c.parent_id)) focusBucketHtml.push(renderClusterCard(c));
    else pushDeferred(roomName, renderClusterCard(c));
  });
  (state.staged_patches || []).forEach(p => {
    const targetNode = state.nodes.find(n => n.id === p.node_id);
    const roomName = targetNode?.ai_layer?.room_cluster || '';
    if (isFocusTarget(roomName, p.node_id)) focusBucketHtml.push(renderPatchCard(p));
    else pushDeferred(roomName, renderPatchCard(p));
  });
  nonBatchStagedNodes.filter(n => !clusteredChildIds.has(n.id)).forEach(node => {
    const roomName = node.ai_layer?.room_cluster || node.room_cluster || 'General';
    if (isFocusTarget(roomName, node.raw_parent_id || node.id)) focusBucketHtml.push(renderStagedNodeCard(node));
    else pushDeferred(roomName, renderStagedNodeCard(node));
  });

  const focusSection = `
    <div class="staging-bucket staging-bucket-focus">
      <div class="staging-bucket-header">🎯 Focus Approval Spot (${focusBucketHtml.length})</div>
      ${focusBucketHtml.length ? focusBucketHtml.join('') : '<div class="staging-bucket-empty">No pending items on the active Focus.</div>'}
    </div>`;

  let deferredCount = 0;
  const roomGroupsHtml = Array.from(deferredByRoom.entries()).map(([roomName, cards]) => {
    deferredCount += cards.length;
    return `<details class="staging-room-drawer">
      <summary>📁 ${escapeHtml(roomName)} (${cards.length} deferred)</summary>
      <div class="staging-room-cards">${cards.join('')}</div>
    </details>`;
  }).join('');

  const deferredSection = deferredCount > 0 ? `
    <div class="staging-bucket staging-bucket-rooms">
      <div class="staging-bucket-header">🗂️ Deferral Bucket — Designated Rooms (${deferredCount})</div>
      ${roomGroupsHtml}
    </div>` : '';

  const debateSection = debateItems.length ? `
    <details class="staging-debate-strip">
      <summary>💬 Open for Debate / Declined (${debateItems.length})</summary>
      <div class="staging-debate-list">
        ${debateItems.map(d => `
          <div class="staging-debate-item">
            <span><strong>${escapeHtml(d.title)}</strong> <em>(${escapeHtml(d.room_cluster || d.kind)})</em></span>
            <div style="display:flex;gap:4px;">
              <button type="button" class="secondary" onclick="reStageDeclinedItem('${d.id}')" style="padding:1px 6px;font-size:0.62rem;">↩ Re-Stage</button>
              <button type="button" class="secondary" onclick="dismissDeclinedDebateItem('${d.id}')" style="padding:1px 6px;font-size:0.62rem;">🗑 Dismiss</button>
            </div>
          </div>`).join('')}
      </div>
    </details>` : '';

  list.innerHTML = focusSection + deferredSection + debateSection;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Zero-re-render live typing sync (never destroys active input/textarea; touches sync_meta for LWW)
function updateNodeNotesSilent(nodeId, val) {
  const node = state.nodes.find(n => n.id === nodeId);
  if (!node) return;
  ensureV32NodeFields(node);
  node.human_layer.raw_notes = val;
  node.ai_explanation = val;
  node.cognitive.ai_understanding = val;
  touchNodeSyncMeta(node, 'human_node_inspector');
  syncState();
  const webNotes = document.querySelector(`.web-node[data-node-id="${nodeId}"] .node-notes-editable`);
  if (webNotes && document.activeElement !== webNotes) webNotes.textContent = val;
}

function updateNodeQuestionSilent(nodeId, val) {
  const node = state.nodes.find(n => n.id === nodeId);
  if (!node) return;
  ensureV32NodeFields(node);
  node.question = val;
  node.cognitive.active_question = val;
  touchNodeSyncMeta(node, 'human_node_inspector');
  syncState();
}

function updateHumanNotesSilent(nodeId, val) {
  const node = state.nodes.find(n => n.id === nodeId);
  if (!node) return;
  ensureV32NodeFields(node);
  node.human_notes = val;
  node.tri_modal.human_text = val;
  node.cognitive.human_intent_notes = String(val || '').split(/\n+/).filter(Boolean);
  computeLiveUrgency(node);
  const badgeEl = document.getElementById(`spec_emotion_${nodeId}`);
  if (badgeEl) badgeEl.innerHTML = renderEmotionBadgeHtml(node);
  touchNodeSyncMeta(node, 'human_node_inspector');
  evaluatePredictiveBlindSpots();
  syncState();
}

function addProjectedRisk(nodeId, riskText) {
  const node = state.nodes.find(n => n.id === nodeId);
  const clean = String(riskText || '').trim();
  if (!node || !clean) return;
  ensureV32NodeFields(node);
  if (!Array.isArray(node.projected_issues)) node.projected_issues = [];
  if (!node.projected_issues.includes(clean)) node.projected_issues.push(clean);
  computeLiveUrgency(node);
  touchNodeSyncMeta(node, 'human_node_inspector');
  stepWebAiLayout('urgency_updated', { skipRender: true });
  syncState();
  renderAll();
}

function removeProjectedRisk(nodeId, idx) {
  const node = state.nodes.find(n => n.id === nodeId);
  if (!node || !Array.isArray(node.projected_issues)) return;
  ensureV32NodeFields(node);
  node.projected_issues.splice(idx, 1);
  computeLiveUrgency(node);
  touchNodeSyncMeta(node, 'human_node_inspector');
  stepWebAiLayout('urgency_updated', { skipRender: true });
  syncState();
  renderAll();
}

function updateNodeSummarySilent(nodeId, val) {
  const node = state.nodes.find(n => n.id === nodeId);
  if (!node) return;
  ensureV32NodeFields(node);
  node.human_layer.summary = val;
  node.cognitive.title = val;
  touchNodeSyncMeta(node, 'human_node_inspector');
  syncState();
  const webTitle = document.querySelector(`.web-node[data-node-id="${nodeId}"] .node-title-editable`);
  if (webTitle && document.activeElement !== webTitle) webTitle.textContent = val;
  renderRoomsQueueList();
}

function setZoneRoomFilter(room) {
  state.zone_room_filter = room || 'ALL';
  renderRoomsTabs();
  renderRoomsQueueList();
}

function onRoomsSearchInput(q) {
  state.zone_search = String(q || '');
  renderRoomsQueueList();
}

function toggleZoneUrgentOnly() {
  state.zone_urgent_only = !state.zone_urgent_only;
  renderRoomsTabs();
  renderRoomsQueueList();
}

function pinToZone(nodeId) {
  if (typeof bindZoneTempFocus === 'function') {
    bindZoneTempFocus(nodeId, { reason: 'Pinned card to Zone conversation focus' });
    return;
  }
  state.zone_pinned_id = nodeId;
  state.zone_temp_focus_id = nodeId;
  localStorage.setItem('exocortex_zone_pinned_id', nodeId);
  localStorage.setItem('exocortex_zone_temp_focus_id', nodeId);
  const node = state.nodes.find(n => n.id === nodeId);
  if (node) {
    node.last_focused_at = Date.now();
    node.focus_count = (node.focus_count || 0) + 1;
    evaluatePredictiveBlindSpots();
    syncState();
  }
  renderPinnedZoneCard();
  renderRoomsWikiCard();
  renderWebView();
}

async function explainNodeWithGemini(nodeId) {
  const node = state.nodes.find(n => n.id === nodeId);
  if (!node) return;
  ensureV29NodeFields(node);
  const apiKey = getEffectiveGeminiKey();
  if (!apiKey) {
    alert('Save a Gemini API Key first to run AI Explain.');
    return;
  }

  const btn = document.getElementById('btn_ai_explain_zone');
  if (btn) btn.textContent = '✨ Analyzing...';

  try {
    const snap = typeof buildNodeSituationSnapshot === 'function' ? buildNodeSituationSnapshot(node) : null;
    const neighborNames = (node.ai_layer.edges || []).map(eid => {
      const t = state.nodes.find(n => n.id === eid);
      return t ? `${t.human_layer.summary} (${t.ai_layer.room_cluster})` : eid;
    });
    const codeContext = node.ai_layer.code_snippet || node.ai_explanation || node.human_layer.raw_notes || '';
    const prompt = `Analyze this Exocortex node using its live situation_snapshot telemetry. Keep it crystal clear for a human developer.
Node: ${node.human_layer.summary} | Room: ${node.ai_layer.room_cluster} | Source: ${node.ai_layer.source_pointer || 'None'}
Situation Snapshot: ${JSON.stringify(snap || {})}
Connected To: ${neighborNames.join(', ') || 'None'}
Existing Human Notes (do not erase): ${node.human_notes || 'None'}
Code / Context:\n${codeContext.slice(0, 2400)}
Return strict JSON: {"question":"1 concise situation-specific question citing an actual drift, blocker, or emotion_breakdown driver from situation_snapshot, or empty string '' if VERIFIED_DONE or no genuine ambiguity","plain_english":"2-3 plain-English sentences explaining what it does.","pseudocode":"Numbered step-by-step human-readable pseudocode (Step 1: ..., Step 2: ...).","suggested_fix":"Concrete plain-English fix or safeguard to approve and apply (empty string if none).","how_it_connects":"1 sentence on how it links to neighbors.","projected_issues":["short concrete failure mode or blind spot 1","short concrete failure mode 2"]}`;

    const resp = await fetch(getGeminiEndpoint('fast'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-goog-api-key': apiKey },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.2, responseMimeType: 'application/json' }
      })
    });

    const text = await resp.text();
    if (!resp.ok) {
      showGeminiError(resp.status, text.slice(0, 120));
      throw new Error(`HTTP ${resp.status}`);
    }
    dismissGeminiError();
    updateGeminiKeyStatusUI(true);

    const json = JSON.parse(text);
    const raw = json.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
    const parsed = JSON.parse(raw);
    if (parsed.question) node.question = parsed.question;
    if (parsed.plain_english) {
      node.ai_explanation = parsed.plain_english;
      node.human_layer.raw_notes = parsed.plain_english;
    }
    if (parsed.how_it_connects) node.ai_layer.helper_notes = `<strong>🔗 Connections:</strong> ${escapeHtml(parsed.how_it_connects)}`;
    if (parsed.pseudocode) node.pseudocode = parsed.pseudocode;
    if (parsed.suggested_fix !== undefined) node.suggested_fix = parsed.suggested_fix;
    if (Array.isArray(parsed.projected_issues)) {
      node.projected_issues = Array.from(new Set([...(node.projected_issues || []), ...parsed.projected_issues.filter(Boolean)]));
    }
    node.ai_response = renderAiResponseMarkup(node);
    if (typeof syncNodeTriModalLogic === 'function') syncNodeTriModalLogic(node, { aiSummaryHint: parsed.plain_english || '' });
    touchNodeSyncMeta(node, 'human_node_inspector');
    evaluatePredictiveBlindSpots();
    syncState();
    renderAll();
  } catch (err) {
    console.error('[AI Explain Error]', err);
    if (btn) btn.textContent = '✨ Re-Analyze & Predict Risks';
  }
}

// Humanize technical symbol names (e.g. ensureDriverGuildChannel_ -> Ensure Driver Guild Channel)
function humanizeSymbolName(raw) {
  let s = String(raw || '').trim();
  if (!s) return 'Untitled Concept';
  if (/^(CH|SH|TAB)_/i.test(s)) {
    const prefix = s.slice(0, 3).toUpperCase();
    const rest = s.slice(3).replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, ch => ch.toUpperCase());
    return prefix === 'CH_' ? `${rest} Channel` : `${rest} Table`;
  }
  s = s.replace(/_+$/g, '').replace(/_/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/\s+/g, ' ').trim();
  return s.replace(/\b\w/g, ch => ch.toUpperCase());
}

function isAutoPlaceholderQuestion(q) {
  const s = String(q || '').trim();
  if (!s) return true;
  return (
    /^What is the purpose, rule, or edge case of\b/i.test(s) ||
    /^What does\s+.+\(\)\s+do,\s+and what (?:breaks|happens) if (?:its dependencies )?fail/i.test(s) ||
    /^What does\s+.+\s+do,\s+and what happens if it fails\??$/i.test(s) ||
    /^What schema does\s+.+\s+store,\s+and which functions read or mutate it\??$/i.test(s) ||
    /^Should\s+".+"\s+stay strictly scoped to\b/i.test(s) ||
    /^What exact inputs and success rule should\s+".+"\s+enforce\b/i.test(s) ||
    /^How should\s+".+"\s+be verified(?:\s+or implemented)?\??$/i.test(s) ||
    /^How does\s+.+\s+connect to the rest of the project architecture\??$/i.test(s) ||
    /^What rule or implementation step is needed for\s+/i.test(s) ||
    /^What input validation or edge-case check does\s+/i.test(s) ||
    /^What are the 2-3 main Rooms \(modules\) we should break\s+/i.test(s) ||
    /^What exact inputs and return rules verify this newly re-aligned procedure context\??$/i.test(s) ||
    /^What specific task milestones or tests satisfying this local neighbor interface should be set\??$/i.test(s) ||
    /^What are the precise parameter structures, argument types, and return contract rules\b/i.test(s) ||
    /^What are the exact column indices, data types, and primary lookup keys\b/i.test(s) ||
    /^What exact system test assertions or validation criteria are required\b/i.test(s) ||
    /^What concrete, step-by-step technical implementation phases are required\b/i.test(s) ||
    /should it stay linked or split\?|Unlinked — drag near a related card|Open Goal Room to inspect room-scoped urgency/i.test(s)
  );
}

// V3.3.0 Live Dynamic Urgency Scoring (replaces static 5/10 fallback)
// V3.3.3 Blocker vs. Preference split + Skip support
function computeGraphCyclesAndMetrics(projNodes = getProjectNodes()) {
  const list = Array.isArray(projNodes) ? projNodes : [];
  const nodeMap = new Map(list.map(n => [n.id, n]));
  const outMap = new Map();
  const inMap = new Map();
  list.forEach(n => { outMap.set(n.id, new Set()); inMap.set(n.id, new Set()); });
  list.forEach(n => {
    const edges = ((n.ai_layer && n.ai_layer.edges) || []).concat((n.topology && n.topology.outputs_to) || []);
    edges.forEach(eid => {
      if (!eid || eid === n.id || !nodeMap.has(eid) || isDisjointLocked(n.id, eid)) return;
      const target = nodeMap.get(eid);
      // Ignore symmetric parent<->child provenance back-edges & knode-* doc-section bidirectional links
      if (n.raw_parent_id === eid) return;
      if (target && n.raw_parent_id && target.raw_parent_id === n.raw_parent_id && (target.ai_layer?.edges || []).includes(n.id)) {
        // Orient sibling split-card edges strictly forward by offset/ID so bidirectional links never form false cycles
        const offA = n.docMemoryRef?.startOffset ?? 0;
        const offB = target.docMemoryRef?.startOffset ?? 0;
        if (offA > offB || (offA === offB && String(n.id) > String(eid))) return;
      }
      if (String(n.id).startsWith('knode-') && String(eid).startsWith('knode-') && (target.ai_layer?.edges || []).includes(n.id)) {
        if (String(n.id) > String(eid)) return; // Treat sequential doc-card links as undirected
      }
      outMap.get(n.id).add(eid);
      inMap.get(eid).add(n.id);
    });
  });

  const color = new Map(), stack = [], inCycleSet = new Set(), backEdges = [];
  const dfs = (u) => {
    color.set(u, 1);
    stack.push(u);
    for (const v of (outMap.get(u) || [])) {
      const c = color.get(v) || 0;
      if (c === 1) {
        backEdges.push({ from: u, to: v });
        const idx = stack.indexOf(v);
        if (idx >= 0) { for (let i = idx; i < stack.length; i++) inCycleSet.add(stack[i]); }
      } else if (c === 0) dfs(v);
    }
    stack.pop();
    color.set(u, 2);
  };
  list.forEach(n => { if ((color.get(n.id) || 0) === 0) dfs(n.id); });

  const depthMemo = new Map();
  const getDepth = (id, seen = new Set()) => {
    if (depthMemo.has(id)) return depthMemo.get(id);
    if (seen.has(id)) return 0;
    seen.add(id);
    const outs = Array.from(outMap.get(id) || []);
    if (!outs.length) { depthMemo.set(id, 0); return 0; }
    let maxD = 0;
    outs.forEach(o => { maxD = Math.max(maxD, 1 + getDepth(o, new Set(seen))); });
    depthMemo.set(id, maxD);
    return maxD;
  };
  const getFanOut = (id) => {
    const visited = new Set([id]), q = [id];
    while (q.length) {
      const cur = q.shift();
      for (const caller of (inMap.get(cur) || [])) {
        if (!visited.has(caller)) { visited.add(caller); q.push(caller); }
      }
    }
    return Math.max(0, visited.size - 1);
  };
  const metrics = new Map();
  list.forEach(n => metrics.set(n.id, {
    inCycle: inCycleSet.has(n.id),
    dependencyDepth: getDepth(n.id),
    downstreamFanOut: getFanOut(n.id),
    outDegree: (outMap.get(n.id) || new Set()).size
  }));
  return { metrics, backEdges, inCycleSet };
}

const DEFAULT_MERMAID_STATE_SPEC = `stateDiagram-v2
  [*] --> RAW_INTAKE
  RAW_INTAKE --> ACTIVE_PROOFING : enter_proofing
  state ACTIVE_PROOFING {
    [*] --> CHECKING
    CHECKING --> BLOCKED : hard_blocker
    BLOCKED --> CHECKING : blocker_cleared
  }
  ACTIVE_PROOFING --> VERIFIED_DONE : verified_pass
  VERIFIED_DONE --> [*]`;

const ALLOWED_TRANSITIONS = {
  RAW_INTAKE: ['RAW_INTAKE', 'STAGED_CO_THOUGHT', 'ACTIVE_PROOFING'],
  STAGED_CO_THOUGHT: ['STAGED_CO_THOUGHT', 'ACTIVE_PROOFING', 'COMMITTED_CODE', 'VERIFIED_DONE'],
  ACTIVE_PROOFING: ['ACTIVE_PROOFING', 'STAGED_CO_THOUGHT', 'COMMITTED_CODE', 'VERIFIED_DONE'],
  COMMITTED_CODE: ['COMMITTED_CODE', 'VERIFIED_DONE'],
  VERIFIED_DONE: ['VERIFIED_DONE', 'COMMITTED_CODE']
};

function getProjectMermaidSpec(projectId = state.active_project_id) {
  const pid = projectId || 'Auto_Pitcher';
  if (state.project_mermaid_specs && typeof state.project_mermaid_specs[pid] === 'string' && state.project_mermaid_specs[pid].trim()) {
    return state.project_mermaid_specs[pid];
  }
  return DEFAULT_MERMAID_STATE_SPEC;
}

function setProjectMermaidSpec(projectId, specText) {
  const pid = projectId || state.active_project_id || 'Auto_Pitcher';
  if (!state.project_mermaid_specs) state.project_mermaid_specs = {};
  state.project_mermaid_specs[pid] = String(specText || '').trim() || DEFAULT_MERMAID_STATE_SPEC;
  try {
    localStorage.setItem('exocortex_project_mermaid_specs', JSON.stringify(state.project_mermaid_specs));
  } catch (e) {}
}

function onProjectMermaidSpecInput(specText) {
  setProjectMermaidSpec(state.active_project_id, specText);
  if (typeof renderWebMermaidBlueprint === 'function') renderWebMermaidBlueprint();
}

function transitionNodeState(node, nextState, trigger = 'system') {
  if (!node) return { ok: false, drift: false };
  ensureV32NodeFields(node);
  const fromState = node.lifecycle_state || 'RAW_INTAKE';
  const validTargets = ALLOWED_TRANSITIONS[fromState] || ['RAW_INTAKE', 'ACTIVE_PROOFING', 'VERIFIED_DONE'];
  const isHumanReopen = fromState === 'VERIFIED_DONE' && nextState === 'ACTIVE_PROOFING' && trigger === 'human_reopen';
  const isDirectHumanResolve = fromState === 'RAW_INTAKE' && nextState === 'VERIFIED_DONE' && ['zone_question_answered', 'accept_proposed_resolved', 'zone_kb_mark_resolved', 'approve_and_spawn'].includes(trigger);
  const isAllowed = validTargets.includes(nextState) || isHumanReopen || isDirectHumanResolve;
  const ts = new Date().toISOString();

  if (!Array.isArray(node.state_trace)) node.state_trace = [];
  node.state_trace.push({ ts, from: fromState, to: nextState, trigger, drift: !isAllowed });
  node.state_trace = node.state_trace.slice(-25);

  if (isAllowed) {
    node.lifecycle_state = nextState;
    if (nextState === 'VERIFIED_DONE' || nextState === 'COMMITTED_CODE') {
      node.lifecycle_state = 'VERIFIED_DONE';
      node.stage_state = 'COMMITTED_CODE';
      node.sub_state = 'HEALTHY';
      node.lean_locked = false;
    } else if (nextState === 'STAGED_CO_THOUGHT') {
      node.stage_state = 'STAGED_CO_THOUGHT';
      node.sub_state = 'CO_THINKING_PAUSE';
      node.lean_locked = true;
    } else if (nextState === 'ACTIVE_PROOFING') {
      const hasBlk = ['broken', 'spec_conflict'].includes(node.ai_layer?.status) || ['FAIL', 'DEVICE_CONFLICT', 'ENV_BLOCKER'].includes(node.verify_emotion?.status);
      node.sub_state = node.lean_locked ? 'CO_THINKING_PAUSE' : (hasBlk ? 'BLOCKED' : 'CHECKING');
    }
  } else {
    if (!node.emotion_breakdown) node.emotion_breakdown = { score: 5, tier: 'ACTIVE', drivers: [], connection_story: '', resolution_paths: [], fan_out_muted: Boolean(node.fan_out_muted) };
    if (!Array.isArray(node.emotion_breakdown.drivers)) node.emotion_breakdown.drivers = [];
    if (!node.emotion_breakdown.drivers.includes('STATE_DRIFT')) node.emotion_breakdown.drivers.unshift('STATE_DRIFT');
  }
  touchNodeSyncMeta(node, 'state_machine_transition', { action: 'state_transition', summary: `${fromState} -> ${nextState} (${trigger})${isAllowed ? '' : ' [DRIFT]'}` });
  return { ok: isAllowed, drift: !isAllowed };
}

function toggleMuteFanOut(nodeId) {
  const node = state.nodes.find(n => n.id === nodeId);
  if (!node) return;
  ensureV32NodeFields(node);
  node.fan_out_muted = !node.fan_out_muted;
  computeLiveUrgency(node);
  touchNodeSyncMeta(node, 'human_node_inspector', { action: 'toggle_fan_out_mute', summary: `fan_out_muted=${node.fan_out_muted}` });
  syncState();
  renderAll();
}

function handoffResolutionToZone(nodeId) {
  const node = state.nodes.find(n => n.id === nodeId);
  if (!node) return;
  ensureV32NodeFields(node);
  const urg = computeLiveUrgency(node);
  const eb = node.emotion_breakdown || urg.emotion_breakdown || {};
  const drivers = Array.isArray(eb.drivers) && eb.drivers.length ? eb.drivers : ['Open review'];
  const resolutions = Array.isArray(eb.resolution_paths) && eb.resolution_paths.length
    ? eb.resolution_paths
    : ['1. Confirm expected behavior in Zone and mark resolved'];
  const neighbors = typeof getOneHopNeighbors === 'function'
    ? getOneHopNeighbors(node).slice(0, 4).map(nb => humanizeSymbolName(nb.human_layer?.summary || nb.id))
    : [];
  const title = humanizeSymbolName(node.human_layer?.summary || node.id);

  const badge = formatNodeOrRoomUrgencyBadge(node);
  if (typeof bindZoneTempFocus === 'function') {
    bindZoneTempFocus(node.id, { reason: `Resolving ${title} (${badge.text})` });
  } else {
    setActiveFocusNode(node.id, { bindZoneFocus: true, reason: `Resolving ${title}` });
  }
  if (node.lifecycle_state === 'RAW_INTAKE') {
    transitionNodeState(node, 'ACTIVE_PROOFING', 'emotion_zone_handoff');
  }

  if (!Array.isArray(node.chat_history)) node.chat_history = [];
  node.chat_history.push({
    role: 'ai',
    text: `🧠 Resolution Hand-Off for "${title}" (${badge.text} · ${node.question_type || 'PREF'}):\nDrivers: ${drivers.join(' · ')}\n${neighbors.length ? `1-Hop Context: ${neighbors.join(', ')}\n` : ''}Suggested Paths:\n${resolutions.join('\n')}`,
    pseudocode: '',
    staged_fix: ''
  });

  switchExocortexView('zone');
  const inputEl = document.getElementById('zone_chat_input');
  if (inputEl) {
    inputEl.value = `Resolve "${title}": [${drivers.slice(0, 2).join('; ')}] — ${resolutions[0]}`;
    if (typeof autoResizeChatInput === 'function') autoResizeChatInput(inputEl);
    inputEl.focus();
  }
  syncState();
  renderAll();
}

function toggleWebMermaidBlueprint() {
  state.web_mermaid_open = !state.web_mermaid_open;
  const btn = document.getElementById('btn_web_mermaid_blueprint');
  if (btn) btn.classList.toggle('active', state.web_mermaid_open);
  renderWebMermaidBlueprint();
}

function buildMermaidStateSvg(spec, activeState, activeSub, hasDrift, focusNode = null) {
  const edgeLabels = [];
  String(spec || '').split(/\r?\n/).forEach(line => {
    const m = line.match(/([A-Za-z0-9_]+)\s*-->\s*([A-Za-z0-9_]+)(?:\s*:\s*(.+))?/);
    if (m) edgeLabels.push({ from: m[1], to: m[2], label: (m[3] || '').trim() });
  });
  const isCoThoughtPaused = activeState === 'STAGED_CO_THOUGHT' || activeSub === 'CO_THINKING_PAUSE' || Boolean(focusNode && focusNode.lean_locked);
  const isActive = (st) => {
    if (st === 'ACTIVE_PROOFING' && (activeState === 'ACTIVE_PROOFING' || isCoThoughtPaused)) return true;
    if (st === 'VERIFIED_DONE' && (activeState === 'VERIFIED_DONE' || activeState === 'COMMITTED_CODE')) return true;
    return activeState === st;
  };
  const boxStyle = (st, baseFill, baseStroke) => {
    if (isActive(st)) {
      if (hasDrift) return 'fill="#FEE2E2" stroke="#DC2626" stroke-width="3"';
      if (st === 'ACTIVE_PROOFING' && isCoThoughtPaused) return 'fill="#FEF3C7" stroke="#D97706" stroke-width="3"';
      return 'fill="#DBEAFE" stroke="#2563EB" stroke-width="3"';
    }
    return `fill="${baseFill}" stroke="${baseStroke}" stroke-width="1.5"`;
  };
  const lbl1 = (edgeLabels.find(e => e.from === 'RAW_INTAKE' && e.to === 'ACTIVE_PROOFING')?.label) || 'proofing';
  const lbl2 = (edgeLabels.find(e => e.from === 'ACTIVE_PROOFING' && e.to === 'VERIFIED_DONE')?.label) || 'pass';
  const codePtr = focusNode ? (focusNode.micro_summary?.fn_code_pointer || `${focusNode.ai_layer?.source_pointer || 'Local'} · ${focusNode.human_layer?.summary || focusNode.id}()`) : '';
  return `<svg viewBox="0 0 740 152" width="100%" height="146" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Mermaid State Blueprint">
    <defs><marker id="mm-arrow" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto"><path d="M0,0 L0,6 L7,3 z" fill="#475569" /></marker></defs>
    <circle cx="24" cy="68" r="9" fill="#0F172A" />
    <line x1="33" y1="68" x2="66" y2="68" stroke="#475569" stroke-width="2" marker-end="url(#mm-arrow)" />
    <rect x="68" y="38" width="142" height="60" rx="10" ${boxStyle('RAW_INTAKE', '#F8FAFC', '#94A3B8')} />
    <text x="139" y="64" text-anchor="middle" font-size="12" font-weight="700" fill="#0F172A">RAW_INTAKE</text>
    <text x="139" y="81" text-anchor="middle" font-size="10" fill="#475569">${isActive('RAW_INTAKE') ? '● ACTIVE NOW' : 'Unreviewed capture'}</text>
    <line x1="210" y1="68" x2="254" y2="68" stroke="#475569" stroke-width="2" marker-end="url(#mm-arrow)" />
    <text x="232" y="60" text-anchor="middle" font-size="9" fill="#475569">${escapeHtml(lbl1)}</text>
    <rect x="256" y="14" width="248" height="108" rx="12" ${boxStyle('ACTIVE_PROOFING', '#FFFBEB', '#D97706')} />
    <text x="380" y="34" text-anchor="middle" font-size="11" font-weight="700" fill="#0F172A">${isCoThoughtPaused ? '⏸ STAGED_CO_THOUGHT' : 'ACTIVE_PROOFING'}</text>
    <rect x="266" y="44" width="72" height="62" rx="7" fill="${isActive('ACTIVE_PROOFING') && activeSub === 'CHECKING' ? '#DBEAFE' : '#FFFFFF'}" stroke="${isActive('ACTIVE_PROOFING') && activeSub === 'CHECKING' ? '#2563EB' : '#CBD5E1'}" stroke-width="${isActive('ACTIVE_PROOFING') && activeSub === 'CHECKING' ? '2.5' : '1'}" />
    <text x="302" y="70" text-anchor="middle" font-size="9.5" font-weight="700" fill="#1E293B">CHECKING</text>
    <text x="302" y="85" text-anchor="middle" font-size="8.5" fill="#64748B">PREF / Audit</text>
    <rect x="344" y="44" width="76" height="62" rx="7" fill="${isCoThoughtPaused ? '#FEF3C7' : '#FFFFFF'}" stroke="${isCoThoughtPaused ? '#D97706' : '#CBD5E1'}" stroke-width="${isCoThoughtPaused ? '2.5' : '1'}" />
    <text x="382" y="68" text-anchor="middle" font-size="9" font-weight="700" fill="#92400E">⏸ PAUSE</text>
    <text x="382" y="82" text-anchor="middle" font-size="8" fill="#B45309">🔒 Lean Lock</text>
    <rect x="426" y="44" width="68" height="62" rx="7" fill="${isActive('ACTIVE_PROOFING') && activeSub === 'BLOCKED' ? '#FEE2E2' : '#FFFFFF'}" stroke="${isActive('ACTIVE_PROOFING') && activeSub === 'BLOCKED' ? '#DC2626' : '#CBD5E1'}" stroke-width="${isActive('ACTIVE_PROOFING') && activeSub === 'BLOCKED' ? '2.5' : '1'}" />
    <text x="460" y="70" text-anchor="middle" font-size="9.5" font-weight="700" fill="#991B1B">BLOCKED</text>
    <text x="460" y="85" text-anchor="middle" font-size="8.5" fill="#B91C1C">Blocker</text>
    <line x1="504" y1="68" x2="544" y2="68" stroke="#475569" stroke-width="2" marker-end="url(#mm-arrow)" />
    <text x="524" y="60" text-anchor="middle" font-size="9" fill="#475569">${escapeHtml(lbl2)}</text>
    <rect x="546" y="38" width="146" height="60" rx="10" ${boxStyle('VERIFIED_DONE', '#F0FDF4', '#16A34A')} />
    <text x="619" y="64" text-anchor="middle" font-size="11" font-weight="700" fill="#14532D">COMMITTED_CODE</text>
    <text x="619" y="81" text-anchor="middle" font-size="9.5" fill="#15803D">${isActive('VERIFIED_DONE') ? '● VERIFIED_DONE' : 'Score = 1/10'}</text>
    <line x1="692" y1="68" x2="716" y2="68" stroke="#475569" stroke-width="2" marker-end="url(#mm-arrow)" />
    <circle cx="725" cy="68" r="8" fill="none" stroke="#0F172A" stroke-width="2" />
    <circle cx="725" cy="68" r="4" fill="#0F172A" />
    ${codePtr ? `<text x="370" y="142" text-anchor="middle" font-size="9.5" font-weight="600" fill="#475569">📍 ${escapeHtml(codePtr.slice(0, 76))}</text>` : ''}
  </svg>`;
}

function renderWebMermaidBlueprint() {
  const container = document.getElementById('web_mermaid_blueprint');
  const btn = document.getElementById('btn_web_mermaid_blueprint');
  if (btn) btn.classList.toggle('active', Boolean(state.web_mermaid_open));
  if (!container) return;
  if (!state.web_mermaid_open) {
    container.style.display = 'none';
    return;
  }
  container.style.display = 'flex';
  const spec = getProjectMermaidSpec(state.active_project_id);
  const focusNode = typeof getActiveFocusNode === 'function' ? getActiveFocusNode() : null;
  if (focusNode) ensureV32NodeFields(focusNode);
  const activeState = focusNode ? (focusNode.lifecycle_state || 'RAW_INTAKE') : '';
  const activeSub = focusNode ? (focusNode.sub_state || 'CHECKING') : '';
  const hasDrift = Boolean(focusNode && Array.isArray(focusNode.state_trace) && focusNode.state_trace.some(t => t.drift));
  const traceItems = (focusNode && Array.isArray(focusNode.state_trace) ? focusNode.state_trace.slice(-4) : []);
  const traceHtml = traceItems.length
    ? traceItems.map(t => `<span class="mermaid-trace-pill${t.drift ? ' drift' : ''}">${escapeHtml(t.from)} → ${escapeHtml(t.to)} (${escapeHtml(t.trigger)})${t.drift ? ' ⚠️ DRIFT' : ''}</span>`).join('')
    : '<span style="color:var(--text-muted);">No transitions logged yet for this card.</span>';

  container.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
      <strong style="font-size:0.76rem;">📐 State Blueprint (Mermaid Live Bridge · ${escapeHtml(state.active_project_id)})</strong>
      <span style="font-size:0.68rem;color:var(--text-muted);">${focusNode ? `Active Card: <strong>${escapeHtml(humanizeSymbolName(focusNode.human_layer?.summary || focusNode.id))}</strong> · <code>${escapeHtml(focusNode.stage_state || activeState)}</code> [${escapeHtml(activeSub)}]${focusNode.lean_locked ? ' · <span style="color:#B45309;font-weight:700;">⏸️ 🔒 Lean Locked</span>' : ''}${hasDrift ? ' · ⚠️ STATE_DRIFT' : ''}` : 'Select a node to highlight its live state'}</span>
    </div>
    <div class="mermaid-svg-wrap">${buildMermaidStateSvg(spec, activeState, activeSub, hasDrift, focusNode)}</div>
    <div class="mermaid-trace-strip"><strong>Trace:</strong> ${traceHtml}</div>
  `;
}

function isPlainIdeaNode(node) {
  if (!node || typeof node !== 'object') return false;
  const nt = String(node.node_type || node.type || 'idea').toLowerCase();
  const isCodeNode = ['function', 'sheet_table', 'code_unit', 'code_ref', 'tracker_ref'].includes(nt);
  if (isCodeNode) return false;
  if (node.lean_check && node.lean_check.status === 'FAILED' && node.is_goal_room_anchor) return false;
  return true;
}

function stripPlainIdeaUrgency(node) {
  if (!node || typeof node !== 'object') return node;
  node.urgency = null;
  node.urgency_score = null;
  node.aiUrgencyScore = null;
  node.blind_spot_score = null;
  if (node.verify_emotion && typeof node.verify_emotion === 'object') {
    node.verify_emotion.urgency_score = null;
  }
  if (node.ai_layer && typeof node.ai_layer === 'object') {
    node.ai_layer.foreground_urgency = null;
  }
  if (node.aiUrgency && typeof node.aiUrgency === 'object') {
    node.aiUrgency.score = null;
    node.aiUrgency.reason = 'Urgency is Goal-Room-scoped (plain idea node has no raw urgency score)';
  }
  if (Array.isArray(node.room_memberships)) {
    node.room_memberships = node.room_memberships.map(m => {
      if (!m || typeof m !== 'object') return m;
      const copy = { ...m };
      delete copy.local_urgency;
      return copy;
    });
  }
  return node;
}

function computeLiveUrgency(node, graphMetricsMap = null) {
  if (!node) return { score: 1, label: 'Done', level: 'healthy', icon: '🟢', deferred: false, skipped: false, effectivePriority: 1, dependencyDepth: 0, downstreamFanOut: 0, inCycle: false, emotion_breakdown: { score: 1, tier: 'DONE', drivers: [], connection_story: '', resolution_paths: [], fan_out_muted: false } };
  ensureV32NodeFields(node);
  if (isPlainIdeaNode(node) && !(Array.isArray(node.logic_contract?.unbound_ifs) && node.logic_contract.unbound_ifs.length > 0)) {
    stripPlainIdeaUrgency(node);
    const leanSt = (node.lean_check && node.lean_check.status) || 'UNCHECKED';
    const roleLabel = (node.room_memberships && node.room_memberships[0] && node.room_memberships[0].role_in_room) || (node.node_type || 'idea');
    node.emotion_breakdown = {
      score: null,
      tier: 'ROOM_SCOPED',
      drivers: [`Role: ${roleLabel}`, `Lean: ${leanSt}`],
      connection_story: 'Urgency is computed on Goal Rooms + attached AI/Lean logic',
      resolution_paths: ['Open Goal Room to inspect room-scoped urgency'],
      fan_out_muted: Boolean(node.fan_out_muted)
    };
    return {
      score: null,
      isPlainIdea: true,
      label: 'Room-Scoped',
      level: leanSt === 'FAILED' ? 'high' : 'room_scoped',
      icon: leanSt === 'FAILED' ? '⚠️' : '🫧',
      deferred: Boolean(node.deferred || node.skipped),
      skipped: Boolean(node.deferred || node.skipped),
      effectivePriority: 0,
      dependencyDepth: 0,
      downstreamFanOut: 0,
      inCycle: Boolean(node.in_cycle),
      emotion_breakdown: node.emotion_breakdown
    };
  }
  const deferred = Boolean(node.deferred || node.skipped);
  const projNodes = getProjectNodes(node.project_id);
  let m = graphMetricsMap && graphMetricsMap.get ? graphMetricsMap.get(node.id) : null;
  if (!m) {
    const outDeg = ((node.ai_layer && node.ai_layer.edges) || []).length;
    const inCount = projNodes.filter(p => p.id !== node.id && ((p.ai_layer && p.ai_layer.edges) || []).includes(node.id)).length;
    m = { inCycle: Boolean(node.in_cycle), dependencyDepth: outDeg === 0 ? 0 : 1, downstreamFanOut: inCount, outDegree: outDeg };
  }
  node.in_cycle = Boolean(m.inCycle);
  if (m.inCycle) node.was_in_cycle = true;

  const edgesArr = Array.isArray(node.ai_layer?.edges) ? node.ai_layer.edges : [];
  const inNeighbors = projNodes.filter(p => p.id !== node.id && ((p.ai_layer?.edges) || []).includes(node.id));
  const outNeighbors = edgesArr.map(eid => projNodes.find(p => p.id === eid)).filter(Boolean);
  const connectionStory = `Upstream: ${inNeighbors.length} (${inNeighbors.slice(0, 2).map(n => humanizeSymbolName(n.human_layer?.summary || n.id)).join(', ') || 'none'}) → Downstream: ${outNeighbors.length} (${outNeighbors.slice(0, 2).map(n => humanizeSymbolName(n.human_layer?.summary || n.id)).join(', ') || 'none'})`;

  const execStatus = node.verify_emotion?.status || 'NEEDS_HUMAN';
  const aiStatus = node.ai_layer?.status || 'healthy';
  const hasContradiction = (Array.isArray(node.contradicts_ids) && node.contradicts_ids.length > 0) || aiStatus === 'spec_conflict';
  const hasEnvBlocker = execStatus === 'ENV_BLOCKER' || (Array.isArray(node.projected_issues) && node.projected_issues.some(i => /missing.*(key|env|token)|env_blocker/i.test(String(i))));
  const hasTestFail = execStatus === 'FAIL' || execStatus === 'DEVICE_CONFLICT' || aiStatus === 'broken';
  const hasHardBlocker = Boolean(hasContradiction || hasEnvBlocker || hasTestFail || m.inCycle);

  const issueCount = Array.isArray(node.projected_issues) ? node.projected_issues.length : 0;
  const activeQ = (node.question || (node.cognitive && node.cognitive.active_question) || '').trim();
  const hasRealQuestion = Boolean(activeQ && !isAutoPlaceholderQuestion(activeQ));
  const hasConnAlert = Boolean(node.ai_layer?.connector_alert);
  const isVerifiedClean = Boolean((node.resolved === true || (execStatus === 'PASS' && issueCount === 0)) && !hasHardBlocker);

  if (isVerifiedClean) {
    if (node.was_in_cycle && node.loop_cooldown_steps > 0) {
      node.loop_cooldown_steps = Math.max(0, node.loop_cooldown_steps - 1);
      node.was_in_cycle = false;
      node.urgency = 4; node.aiUrgencyScore = 4; node.blind_spot_score = 4; node.ai_layer.foreground_urgency = 2;
      node.emotion_breakdown = { score: 4, tier: 'COOLDOWN', drivers: ['Loop Cooldown (1-step)'], connection_story: connectionStory, resolution_paths: ['1. Verify cycle break in Zone'], fan_out_muted: Boolean(node.fan_out_muted) };
      return { score: 4, label: deferred ? 'Deferred · Cooldown' : 'Loop Cooldown (1-step)', level: 'moderate', icon: '🟠', deferred, skipped: deferred, effectivePriority: 4, dependencyDepth: m.dependencyDepth, downstreamFanOut: m.downstreamFanOut, inCycle: false, emotion_breakdown: node.emotion_breakdown };
    }
    node.was_in_cycle = false; node.loop_cooldown_steps = 0; node.resolved = true;
    node.question_answered = true; node.proposed_resolved = false;
    node.question = ''; node.active_question = '';
    if (node.cognitive) node.cognitive.active_question = '';
    node.lifecycle_state = 'VERIFIED_DONE';
    node.sub_state = 'HEALTHY';
    node.urgency = 1; node.aiUrgencyScore = 1; node.blind_spot_score = 1; node.ai_layer.foreground_urgency = 1;
    if (node.verify_emotion) node.verify_emotion.urgency_score = 1.0;
    node.emotion_breakdown = { score: 1, tier: 'DONE', drivers: ['Verified / PASS'], connection_story: connectionStory, resolution_paths: [], fan_out_muted: Boolean(node.fan_out_muted) };
    return { score: 1, label: deferred ? 'Deferred · Done' : 'Done', level: 'healthy', icon: '🟢', deferred, skipped: deferred, effectivePriority: 1, dependencyDepth: m.dependencyDepth, downstreamFanOut: m.downstreamFanOut, inCycle: false, emotion_breakdown: node.emotion_breakdown };
  }
  if (!m.inCycle && node.was_in_cycle && node.loop_cooldown_steps === 0) node.loop_cooldown_steps = 1;

  if (hasHardBlocker) node.question_type = 'BLOCKER';
  else if (!['BLOCKER', 'PREF'].includes(node.question_type)) node.question_type = 'PREF';

  const drivers = [];
  const resolutionPaths = [];
  const symName = String(node.human_layer?.summary || node.id || '').trim().toLowerCase();
  const hasBackupOverlap = symName && projNodes.some(p =>
    p.id !== node.id &&
    String(p.human_layer?.summary || '').trim().toLowerCase() === symName &&
    /pre-guild-backup|\.bak|backup/i.test(`${p.ai_layer?.source_pointer || ''} ${p.docMemoryRef?.docId || ''} ${node.ai_layer?.source_pointer || ''}`)
  );

  const fanOutPts = node.fan_out_muted ? 0 : Math.min(3, Math.floor(edgesArr.length / 5));
  const questionPts = hasRealQuestion ? 1 : (activeQ ? 1 : 0);
  const backupOverlapPts = hasBackupOverlap ? 1 : 0;
  const driftDetected = Array.isArray(node.state_trace) && node.state_trace.some(t => t.drift);
  const unboundIfs = Array.isArray(node.logic_contract?.unbound_ifs) ? node.logic_contract.unbound_ifs : [];
  const unboundIfPts = unboundIfs.length > 0 ? Math.min(4, unboundIfs.length * 2) : 0;

  if (node.fan_out_muted) {
    drivers.push(`Fan-Out Muted (${edgesArr.length} edges -> +0 pts)`);
  } else if (fanOutPts > 0) {
    drivers.push(`High Fan-Out (${edgesArr.length} edges -> +${fanOutPts} pts)`);
    resolutionPaths.push('1. Click [Mute Fan-Out] if this is a shared utility helper');
  }
  if (unboundIfPts > 0) {
    drivers.push(`Missing IF input(s): ${unboundIfs.slice(0, 3).join(', ')}`);
    resolutionPaths.push(`${resolutionPaths.length + 1}. Supply an upstream node producing: ${unboundIfs.slice(0, 2).join(', ')}`);
  }
  if (questionPts > 0) {
    drivers.push(`Open ${node.question_type} Question (+${questionPts} pt)`);
    resolutionPaths.push(`${resolutionPaths.length + 1}. Answer ${node.question_type} question in Zone`);
  }
  if (backupOverlapPts > 0) {
    drivers.push('Duplicate *.pre-guild-backup* overlap (+1 pt)');
    resolutionPaths.push(`${resolutionPaths.length + 1}. Archive or sever duplicate *.pre-guild-backup* node`);
  }
  if (hasConnAlert) drivers.push('Cross-room connector alert (+1 pt)');
  if (driftDetected) {
    drivers.push('STATE_DRIFT');
    resolutionPaths.push(`${resolutionPaths.length + 1}. Reconcile invalid state transition in Rooms/Zone`);
  }

  let score = 1 + fanOutPts + unboundIfPts + questionPts + backupOverlapPts + (hasConnAlert ? 1 : 0) + (issueCount > 0 ? Math.min(2, issueCount) : 0);

  if (hasHardBlocker) {
    if (hasContradiction) drivers.unshift('Contradiction / Spec Conflict');
    if (hasEnvBlocker) drivers.unshift('Missing Env / Key Blocker');
    if (hasTestFail) drivers.unshift(`Test / Exec Failure (${execStatus})`);
    if (m.inCycle) drivers.unshift('Circular Dependency Cycle');
    score = Math.max(8, Math.min(10, score + 5));
    node.sub_state = node.lean_locked ? 'CO_THINKING_PAUSE' : 'BLOCKED';
    resolutionPaths.unshift('1. Resolve hard blocker / contradiction in Zone Brainstorm');
  } else {
    node.sub_state = node.lean_locked ? 'CO_THINKING_PAUSE' : 'CHECKING';
    if (node.lean_locked) {
      drivers.push('CO_THINKING_PAUSE (Lean Locked)');
    }
    if (unboundIfs.length > 0) {
      score = Math.max(6, score);
    } else if (node.question_type === 'PREF') {
      score = Math.min(4, score);
    }
  }

  if (!resolutionPaths.length) {
    resolutionPaths.push('Review in Zone and click [Mark Answered] to set VERIFIED_DONE');
  }

  const normalizedResolutionPaths = resolutionPaths.map((step, idx) =>
    `${idx + 1}. ${String(step || '').replace(/^\d+\.\s*/, '').trim()}`
  );

  score = Math.max(1, Math.min(10, Math.round(score)));
  const tier = score >= 7 ? 'BLOCKER' : (score >= 4 ? 'ACTIVE' : 'LOW');
  node.emotion_breakdown = {
    score,
    tier,
    drivers,
    connection_story: connectionStory,
    resolution_paths: normalizedResolutionPaths,
    fan_out_muted: Boolean(node.fan_out_muted)
  };
  node.urgency = score; node.aiUrgencyScore = score; node.blind_spot_score = score;
  if (node.verify_emotion) node.verify_emotion.urgency_score = score;
  node.ai_layer.foreground_urgency = score >= 7 ? 3 : (score >= 4 ? 2 : 1);

  if (score >= 7) return { score, label: deferred ? 'Deferred · High' : 'High Priority', level: 'high', icon: '🔴', deferred, skipped: deferred, effectivePriority: score, dependencyDepth: m.dependencyDepth, downstreamFanOut: m.downstreamFanOut, inCycle: m.inCycle, emotion_breakdown: node.emotion_breakdown };
  if (score >= 4) return { score, label: deferred ? 'Deferred · Active' : 'Active Focus', level: 'moderate', icon: '🟠', deferred, skipped: deferred, effectivePriority: score, dependencyDepth: m.dependencyDepth, downstreamFanOut: m.downstreamFanOut, inCycle: m.inCycle, emotion_breakdown: node.emotion_breakdown };
  return { score, label: deferred ? 'Deferred · Low' : 'Low / Parked', level: 'healthy', icon: '🟢', deferred, skipped: deferred, effectivePriority: score, dependencyDepth: m.dependencyDepth, downstreamFanOut: m.downstreamFanOut, inCycle: m.inCycle, emotion_breakdown: node.emotion_breakdown };
}

function sortNodesUrgencyLeafFirst(nodes, graphMetricsMap = null) {
  const list = Array.isArray(nodes) ? nodes.slice() : [];
  const metricsMap = graphMetricsMap || computeGraphCyclesAndMetrics(list).metrics;
  return list.sort((a, b) => {
    const defA = (a.deferred || a.skipped) ? 1 : 0;
    const defB = (b.deferred || b.skipped) ? 1 : 0;
    if (defA !== defB) return defA - defB;
    const uA = computeLiveUrgency(a, metricsMap);
    const uB = computeLiveUrgency(b, metricsMap);
    if (uB.score !== uA.score) return uB.score - uA.score;
    if (uA.dependencyDepth !== uB.dependencyDepth) return uA.dependencyDepth - uB.dependencyDepth;
    if (uB.downstreamFanOut !== uA.downstreamFanOut) return uB.downstreamFanOut - uA.downstreamFanOut;
    return String(a.id).localeCompare(String(b.id));
  });
}

function analyzeAllNodesUrgency(opts = {}) {
  const projNodes = getProjectNodes();
  if (!projNodes.length) return;
  const nowIso = new Date().toISOString();
  const { metrics } = computeGraphCyclesAndMetrics(projNodes);

  projNodes.forEach(node => {
    const urg = computeLiveUrgency(node, metrics);
    const hasBlockerStatus = ['broken', 'spec_conflict'].includes(node.ai_layer?.status) || ['FAIL', 'DEVICE_CONFLICT', 'ENV_BLOCKER'].includes(node.verify_emotion?.status);
    const hasIssues = (node.projected_issues || []).length > 0;
    const reasons = [];
    if (urg.inCycle) reasons.push('Circular loop detected');
    if (hasBlockerStatus) reasons.push(`Execution health: ${node.verify_emotion?.status || node.ai_layer?.status}`);
    if (hasIssues) reasons.push(`${node.projected_issues.length} logic/projected issue(s)`);
    if (urg.downstreamFanOut > 0) reasons.push(`Blast radius: ${urg.downstreamFanOut} downstream`);
    if (urg.deferred) reasons.push('Deferred in queue (urgency unchanged)');
    if (node.resolved && !reasons.length) reasons.push('Verified / resolved');
    node.aiUrgency = { score: urg.score, reason: reasons.length ? reasons.slice(0, 3).join(' · ') : 'System nominal', updatedAt: nowIso, source: 'system_driven_v36' };
    node.urgencyReason = node.aiUrgency.reason;
  });

  evaluateProblemConnectors();
  stepWebAiLayout('urgency_updated', { skipRender: true });
  if (!opts.skipRender) renderAll();
}

function setNodeUrgencyKind() {
  analyzeAllNodesUrgency();
}

function toggleDeferNode(nodeId) {
  const node = state.nodes.find(n => n.id === nodeId);
  if (!node) return;
  ensureV32NodeFields(node);
  node.deferred = !node.deferred;
  node.skipped = node.deferred;
  node.deferredAt = node.deferred ? new Date().toISOString() : null;
  node.skippedAt = node.deferredAt;
  computeLiveUrgency(node);
  touchNodeSyncMeta(node, 'human_node_inspector');
  syncState();
  renderAll();
}

function toggleSkipNode(nodeId) {
  return toggleDeferNode(nodeId);
}

function toggleTheoreticalReference(nodeId) {
  const node = state.nodes.find(n => n.id === nodeId);
  if (!node) return;
  node.is_theoretical_reference = !node.is_theoretical_reference;
  node.manual_reference_lock = node.is_theoretical_reference;
  if (node.is_theoretical_reference) {
    node.question = '';
    if (node.cognitive) node.cognitive.active_question = '';
  }
  syncState();
  renderAll();
}

function reopenCardFollowUp(nodeId) {
  const node = state.nodes.find(n => n.id === nodeId);
  if (!node) return;
  ensureV32NodeFields(node);
  node.resolved = false;
  node.question_answered = false;
  node.proposed_resolved = false;
  node.is_theoretical_reference = false;
  node.human_focus_override = true;
  node.human_focus_weight = 6;
  node.verify_emotion.status = 'NEEDS_HUMAN';
  if (typeof transitionNodeState === 'function') transitionNodeState(node, 'ACTIVE_PROOFING', 'human_reopen');
  node.chat_history = [];
  node.question = '';
  node.active_question = '';
  if (node.cognitive) node.cognitive.active_question = '';
  autoGrillNodeOnFocus(node);
  touchNodeSyncMeta(node, 'human_zone_input');
  syncState();
  renderAll();
}

function getEmotionState(node) {
  return computeLiveUrgency(node);
}

function setHumanFocusWeight(nodeId, val) {
  const node = state.nodes.find(n => n.id === nodeId);
  if (!node) return;
  const parsedVal = Math.max(1, Math.min(10, parseInt(val, 10) || 5));
  node.human_focus_weight = parsedVal;
  node.human_focus_override = parsedVal > 1;
  if (parsedVal === 1) node.resolved = true;
  touchNodeSyncMeta(node, 'human_node_inspector');
  rippleRefreshFromNode(nodeId);
}

function archiveResolvedCards() {
  const projNodes = getProjectNodes();
  const resolvedNodes = projNodes.filter(n => computeLiveUrgency(n).score === 1 || n.resolved === true);
  if (!resolvedNodes.length) {
    if (typeof showProjectScanBanner === 'function') {
      showProjectScanBanner('ℹ️ No resolved (1/10) cards to archive yet. Approve a fix first.', false);
    }
    return;
  }
  const dropIds = new Set(resolvedNodes.map(n => n.id));
  resolvedNodes.forEach(n => {
    n.archived = true;
    n.node_type = 'archived';
    markNodeDeletedId(n.id);
  });
  state.nodes = state.nodes.filter(n => !dropIds.has(n.id));
  const remaining = getProjectNodes();
  const nextId = remaining.length ? remaining[0].id : null;
  if (dropIds.has(state.active_focus)) state.active_focus = nextId;
  if (dropIds.has(state.zone_pinned_id)) state.zone_pinned_id = state.active_focus || nextId;
  syncState();
  renderAll();
  if (typeof showProjectScanBanner === 'function') {
    showProjectScanBanner(`🧹 Archived ${resolvedNodes.length} resolved (1/10) card(s).`, false);
  }
}

// Auto-Refresh all connected 1-hop cards on any edit
function rippleRefreshFromNode(nodeId) {
  const node = state.nodes.find(n => n.id === nodeId);
  if (!node) return;
  ensureV32NodeFields(node);
  const projNodes = getProjectNodes(node.project_id);
  (node.ai_layer.edges || []).forEach(eid => {
    const nb = projNodes.find(x => x.id === eid);
    if (nb) {
      ensureV32NodeFields(nb);
      getEmotionState(nb);
    }
  });
  getEmotionState(node);
  evaluateProblemConnectors();
  syncState();
  renderAll();
}

function renderEmotionBadgeHtml(node) {
  const em = getEmotionState(node);
  const badge = formatNodeOrRoomUrgencyBadge(node);
  const scoreVal = Number(badge.score || 2);
  const pct = scoreVal * 10;
  const isBlk = node && node.question_type === 'BLOCKER';
  const kindTag = isBlk ? '🚧 BLOCKER' : '✨ PREF';
  const kindCls = isBlk ? 'urgency-kind-blocker' : 'urgency-kind-pref';
  const skipTag = em.skipped ? ' <span class="urgency-skip-pill">SKIPPED</span>' : '';
  return `<span class="emotion-pillar-badge emotion-${em.level}" title="4th Pillar Emotion / Room-Scoped Urgency: ${escapeHtml(badge.text)} (${escapeHtml(badge.roomTitle)})">${escapeHtml(badge.text)} <span class="${kindCls}">${kindTag}</span>${skipTag} <span class="emotion-meter"><span class="emotion-meter-fill" style="width:${pct}%;"></span></span></span>`;
}

function clearZoneContextWindow() {
  const candidates = [];
  if (typeof getActiveFocusNode === 'function') candidates.push(getActiveFocusNode());
  if (typeof getStickyFocusRoomAndNode === 'function') {
    const s = getStickyFocusRoomAndNode();
    if (s && s.node) candidates.push(s.node);
  }
  if (typeof getInspectedRoomAndNode === 'function') {
    const ins = getInspectedRoomAndNode();
    if (ins && ins.node) candidates.push(ins.node);
  }
  const seen = new Set();
  const clearedNodeIds = [];
  candidates.forEach(n => {
    if (!n || !n.id || seen.has(n.id)) return;
    seen.add(n.id);
    n.chat_history = [];
    n.last_executed_tool_calls = [];
    clearedNodeIds.push(n.id);
  });

  state.zone_global_chat = [];
  state.last_zone_ai_context = null;
  state.seed_intake_session = null;
  state.pending_attachments = [];
  state.active_split_batch = [];

  if (typeof renderPendingAttachments === 'function') renderPendingAttachments();
  if (typeof closeZoneInlineExplainer === 'function') closeZoneInlineExplainer();
  if (typeof setChatProcessingState === 'function') setChatProcessingState(false);
  if (typeof syncState === 'function') syncState();
  if (typeof renderPinnedZoneCard === 'function') renderPinnedZoneCard();
  if (typeof renderV36BottomRightCapture === 'function') renderV36BottomRightCapture({ skipAutoHydrate: true });

  return { cleared: true, clearedNodeIds };
}

function clearActiveZoneChat() {
  return clearZoneContextWindow();
}

function updateZoneAiStatusPill(forceConnected = null) {
  const pill = document.getElementById('zone_ai_status_pill');
  if (!pill) return;
  const apiKey = getEffectiveGeminiKey();
  const connected = forceConnected !== null ? forceConnected : apiKey.length > 0;
  if (connected) {
    pill.textContent = '🟢 Live AI';
    pill.style.background = '#ECFDF5';
    pill.style.color = '#065F46';
    pill.style.borderColor = '#A7F3D0';
  } else {
    pill.textContent = '🟠 Offline';
    pill.style.background = '#FFFBEB';
    pill.style.color = '#B45309';
    pill.style.borderColor = '#FDE68A';
  }
}

async function testZoneAiConnection() {
  const pill = document.getElementById('zone_ai_status_pill');
  let apiKey = getEffectiveGeminiKey();
  if (!apiKey) {
    if (typeof toggleApiKeyPanel === 'function') toggleApiKeyPanel();
    updateZoneAiStatusPill(false);
    return;
  }
  if (pill) pill.textContent = '⏳ Testing...';
  try {
    const resp = await fetch(getGeminiEndpoint('fast'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-goog-api-key': apiKey },
      body: JSON.stringify({
        contents: [{ parts: [{ text: 'ping' }] }],
        generationConfig: { maxOutputTokens: 1 }
      })
    });
    if (resp.ok) {
      updateZoneAiStatusPill(true);
      updateGeminiKeyStatusUI(true);
    } else {
      updateZoneAiStatusPill(false);
      showGeminiError(resp.status, 'API key test failed.');
    }
  } catch (e) {
    updateZoneAiStatusPill(false);
  }
}

function toggleGrillMode() {
  state.grill_mode = !state.grill_mode;
  const btn = document.getElementById('btn_grill_mode');
  if (btn) {
    btn.textContent = '🎯 Grill';
    btn.classList.toggle('active', !!state.grill_mode);
  }
  const ind = document.getElementById('copilot_grill_indicator');
  if (ind) ind.textContent = state.grill_mode ? '🎯 Scoped' : '⚡ Direct';
}

function toggleShowCodeInChat() {
  state.show_code_in_chat = !state.show_code_in_chat;
  const btn = document.getElementById('btn_show_chat_code');
  if (btn) {
    btn.textContent = '💻 Code';
    btn.classList.toggle('active', !!state.show_code_in_chat);
  }
}

// Rule 3 & 4: Focus Node Gate, Automatic Knowledge Graph Connector Discovery & 1-Hop Scope
function getActiveFocusNode() {
  const projNodes = getProjectNodes();
  if (!projNodes.length) return null;
  const resolveTarget = (idOrNode) => {
    const n = typeof idOrNode === 'string' ? projNodes.find(p => p.id === idOrNode) : idOrNode;
    if (!n) return null;
    if (n.is_ephemeral_focus && n.ephemeral_target_id) {
      return projNodes.find(p => p.id === n.ephemeral_target_id && !p.is_ephemeral_focus) || n;
    }
    return n;
  };
  if (state.active_focus) {
    const focused = resolveTarget(state.active_focus);
    if (focused) return focused;
  }
  if (state.zone_temp_focus_id) {
    const temp = resolveTarget(state.zone_temp_focus_id);
    if (temp) return temp;
  }
  if (state.zone_pinned_id) {
    const pinned = resolveTarget(state.zone_pinned_id);
    if (pinned) return pinned;
  }
  return null;
}

function getZoneTempFocusNode() {
  const projNodes = getProjectNodes();
  if (!projNodes.length) return null;
  const resolveTarget = (id) => {
    const n = projNodes.find(p => p.id === id);
    if (!n) return null;
    if (n.is_ephemeral_focus && n.ephemeral_target_id) {
      return projNodes.find(p => p.id === n.ephemeral_target_id && !p.is_ephemeral_focus) || n;
    }
    return n;
  };
  if (state.zone_temp_focus_id) {
    const temp = resolveTarget(state.zone_temp_focus_id);
    if (temp) return temp;
  }
  if (state.zone_pinned_id) {
    const pinned = resolveTarget(state.zone_pinned_id);
    if (pinned) return pinned;
  }
  return null;
}

function bindZoneTempFocus(nodeId, opts = {}) {
  if (!nodeId) {
    exitFocus({ keepActiveFocus: Boolean(opts.keepInspectFocus), skipRender: Boolean(opts.skipRender) });
    return null;
  }
  const res = enterFocus(nodeId, { ...opts, skipRender: true });
  const node = res ? res.targetNode : null;
  if (node) {
    node.last_focused_at = Date.now();
    node.focus_count = (node.focus_count || 0) + 1;
    syncFocusContextState(node, { reason: opts.reason || 'Bound Zone temporary conversation focus' });
  } else {
    syncFocusContextState(null, { reason: opts.reason || '' });
  }
  if (!opts.skipRender) {
    if (typeof renderWhyHereBanner === 'function') renderWhyHereBanner();
    if (typeof renderPinnedZoneCard === 'function') renderPinnedZoneCard();
    if (typeof renderRoomsWikiCard === 'function') renderRoomsWikiCard();
    if (typeof renderRoomsQueueList === 'function') renderRoomsQueueList();
    if (typeof renderWebView === 'function') renderWebView();
    if (typeof renderEmotionView === 'function') renderEmotionView();
  }
  return node;
}

function checkAiLogicContradiction(node, opts = {}) {
  if (!node) return { contradicts: false, reason: '' };
  if (opts.ai_logic_contradicts === true) {
    return { contradicts: true, reason: opts.contradiction_reason || 'Explicit AI logic contradiction' };
  }
  if (node.conflict_reason) return { contradicts: true, reason: String(node.conflict_reason) };
  if (Array.isArray(node.contradicts_ids) && node.contradicts_ids.length > 0) {
    return { contradicts: true, reason: `Contradicts linked node(s): ${node.contradicts_ids.join(', ')}` };
  }
  if (node.ai_layer?.status === 'spec_conflict') {
    return { contradicts: true, reason: node.ai_layer?.connector_alert || 'Spec conflict in AI layer' };
  }
  const textToCheck = [opts.ai_logic || '', node.tri_modal?.ai_logic || '', node.human_layer?.raw_notes || '', node.ai_explanation || ''].join(' ').trim();
  if (/\b(?:ai_logic_contradicts|self-contradict|mutually exclusive|logical contradiction|contradicts itself)\b/i.test(textToCheck)) {
    return { contradicts: true, reason: 'AI logic detected self-contradictory specification' };
  }
  const polarityPairs = [
    [/\balways\b/i, /\bnever\b/i, 'Conflicting "always" vs "never" directive'],
    [/\bmust\s+(?!not\b)\w+/i, /\b(?:must\s+not|cannot|never)\b/i, 'Conflicting "must" vs "must not / cannot" directive'],
    [/\ballow\b/i, /\b(?:deny|forbid|block|reject)\b/i, 'Conflicting "allow" vs "deny / forbid" directive'],
    [/\benable\b/i, /\bdisable\b/i, 'Conflicting "enable" vs "disable" directive']
  ];
  for (const [posRe, negRe, msg] of polarityPairs) {
    if (posRe.test(textToCheck) && negRe.test(textToCheck)) return { contradicts: true, reason: msg };
  }
  return { contradicts: false, reason: '' };
}

function runStrictLeanCheck(leanCode, node = null, opts = {}) {
  const code = String(leanCode || '').trim();
  const errors = [];
  const symbols = [];

  if (!code) {
    return { status: 'UNCHECKED', ok: false, precheck_ok: false, errors: ['No Lean specification provided'], symbols };
  }

  if (typeof window !== 'undefined' && window.ExocortexEngine && typeof window.ExocortexEngine.precheckLeanContract === 'function') {
    const pre = window.ExocortexEngine.precheckLeanContract(code);
    if (!pre.ok) {
      errors.push(...(pre.errors && pre.errors.length ? pre.errors : [pre.error || 'Lean precheck failed']));
    }
    if (Array.isArray(pre.symbols)) {
      pre.symbols.forEach(s => { if (s && !symbols.includes(s)) symbols.push(s); });
    }
  } else {
    const symMatches = code.matchAll(/\b(?:def|theorem|lemma|structure|inductive|axiom|example)\s+([A-Za-z0-9_']+)/g);
    for (const m of symMatches) {
      if (m[1] && !symbols.includes(m[1])) symbols.push(m[1]);
    }
    if (/def\s+[A-Za-z0-9_']+\s*:\s*Prop\s*:=\s*True\b/.test(code)) {
      errors.push('Placeholder Prop := True stub is not a valid specification');
    }
    if (/\b(?:sorry|admit)\b/.test(code)) {
      errors.push('Incomplete proof marker detected: sorry/admit');
    }
    if (/\?\s*[A-Za-z0-9_]+|\bopen\s+goals?\b|\bunsolved\s+goals?\b/i.test(code)) {
      errors.push('Open/unsolved goal marker detected in Lean proof');
    }
    if (/\b(?:syntax\s+error|type\s+mismatch|application\s+type\s+mismatch|unknown\s+identifier|failed\s+to\s+synthesize|lean_logic_fail|broken\s+proof|tactic\s+failed|kernel\s+error)\b/i.test(code)) {
      const diagMatch = code.match(/([^\n]*(?:syntax\s+error|type\s+mismatch|application\s+type\s+mismatch|unknown\s+identifier|failed\s+to\s+synthesize|lean_logic_fail|broken\s+proof|tactic\s+failed|kernel\s+error)[^\n]*)/i);
      errors.push(diagMatch ? diagMatch[1].trim() : 'Lean tactic/elaboration/kernel error marker detected');
    }
    const codeForDelimiters = code
      .replace(/\/-[\s\S]*?-\//g, ' ')
      .replace(/--[^\n]*/g, ' ')
      .replace(/"(?:\\.|[^"\\])*"/g, '""');
    const openP = (codeForDelimiters.match(/\(/g) || []).length, closeP = (codeForDelimiters.match(/\)/g) || []).length;
    const openB = (codeForDelimiters.match(/\{/g) || []).length, closeB = (codeForDelimiters.match(/\}/g) || []).length;
    const openK = (codeForDelimiters.match(/\[/g) || []).length, closeK = (codeForDelimiters.match(/\]/g) || []).length;
    if (openP !== closeP || openB !== closeB || openK !== closeK) {
      errors.push('Unbalanced Lean delimiters ()/{}/[]');
    }
    if (symbols.length === 0) {
      errors.push('Missing Lean declaration (theorem/def/lemma/structure)');
    }
    if (/\b(?:def|theorem|lemma|example)\s+[A-Za-z0-9_']+/.test(code) && !/:=/.test(code)) {
      errors.push('Lean declaration missing ":=" proof/definition body');
    }
    if (/\b(?:theorem|lemma)\s+[A-Za-z0-9_']+[\s\S]*?:=\s*(?:False|True)\s*$/.test(code)) {
      errors.push('Invalid theorem proof term (:= True/False)');
    }
  }

  if (node) {
    const aiCheck = checkAiLogicContradiction(node, opts);
    if (aiCheck.contradicts) {
      errors.push(`AI logic contradiction: ${aiCheck.reason}`);
    }
  }

  const realVerified = Boolean(
    opts && opts.realLeanReceipt &&
    opts.realLeanReceipt.ok === true &&
    opts.realLeanReceipt.backend === 'lean4' &&
    Number(opts.realLeanReceipt.exit_code) === 0
  );

  if (errors.length > 0) {
    return {
      status: 'FAILED',
      ok: false,
      precheck_ok: false,
      reason: errors[0] || '',
      errors,
      symbols
    };
  }

  return {
    status: realVerified ? 'VERIFIED' : 'PRECHECK_ONLY',
    ok: realVerified,
    precheck_ok: true,
    reason: realVerified ? '' : 'Syntax precheck passed — real Lean 4 verification via /api/lean/verify required.',
    errors: [],
    symbols
  };
}

function verifyLeanSpecSyntaxAndProof(leanCode) {
  const res = runStrictLeanCheck(leanCode, null, {});
  return { ok: res.ok, reason: res.reason, errors: res.errors, symbols: res.symbols };
}

function _extractInlineLeanCode(rawText) {
  const src = String(rawText || '');
  const fenced = src.match(/```lean4?\s*([\s\S]*?)```/i);
  if (fenced && fenced[1] && fenced[1].trim()) return fenced[1].trim();
  const inlineDecl = src.match(/((?:theorem|def|lemma|structure|inductive|axiom)\s+[A-Za-z0-9_']+[\s\S]*)/);
  if (inlineDecl && inlineDecl[1] && (/:=/.test(inlineDecl[1]) || /\bsorry\b/.test(inlineDecl[1]) || /\(/.test(inlineDecl[1]))) {
    return inlineDecl[1].trim();
  }
  return '';
}

function verifyNodeLeanAndAiLogic(node, opts = {}) {
  if (!node) return { status: 'na', reason: '', lean_check: { status: 'UNCHECKED', errors: [], symbols: [] } };
  ensureV32NodeFields(node);
  const aiCheck = checkAiLogicContradiction(node, opts);
  const strict = runStrictLeanCheck(node.tri_modal.lean_code, node, opts);

  if (aiCheck.contradicts) {
    const errs = Array.from(new Set([aiCheck.reason, ...(strict.errors || [])]));
    node.tri_modal.lean_status = 'ai_logic_contradicts';
    node.lean_check = { status: 'FAILED', errors: errs, symbols: strict.symbols || [] };
    if (!node.conflict_reason) node.conflict_reason = aiCheck.reason;
    if (node.verify_emotion) node.verify_emotion.status = 'FAIL';
    if (node.ai_layer) node.ai_layer.status = 'spec_conflict';
    node.projected_issues = Array.from(new Set([...(node.projected_issues || []), ...errs]));
    return { status: 'ai_logic_contradicts', reason: aiCheck.reason, lean_check: node.lean_check };
  }
  if (!strict.precheck_ok && !strict.ok) {
    node.tri_modal.lean_status = 'lean_logic_fail';
    node.lean_check = { status: strict.status === 'UNCHECKED' ? 'UNCHECKED' : 'FAILED', errors: strict.errors || [strict.reason], symbols: strict.symbols || [] };
    if (node.verify_emotion) node.verify_emotion.status = 'FAIL';
    node.projected_issues = Array.from(new Set([...(node.projected_issues || []), ...(strict.errors || [strict.reason])]));
    return { status: 'lean_logic_fail', reason: strict.reason, lean_check: node.lean_check };
  }
  const hasRealLean = Boolean(
    opts && opts.realLeanReceipt &&
    opts.realLeanReceipt.ok === true &&
    opts.realLeanReceipt.backend === 'lean4' &&
    Number(opts.realLeanReceipt.exit_code) === 0
  );
  if (!hasRealLean) {
    node.tri_modal.lean_status = 'draft';
    node.lean_check = { status: 'PRECHECK_ONLY', precheck_ok: true, errors: [], symbols: strict.symbols || [] };
    return { status: 'draft', reason: strict.reason, lean_check: node.lean_check };
  }
  node.tri_modal.lean_status = 'verified';
  node.lean_check = { status: 'VERIFIED', backend: 'lean4', lean_version: opts.realLeanReceipt.lean_version || '', errors: [], symbols: strict.symbols || [] };
  if (node.verify_emotion && node.verify_emotion.status !== 'PASS') node.verify_emotion.status = 'PASS';
  return { status: 'verified', reason: '', lean_check: node.lean_check };
}

function synthesizeLeanDraftForNode(node, opts = {}) {
  if (!node) return '';
  ensureV32NodeFields(node);
  const rawSym = String(node.human_layer?.summary || node.title || node.id || 'spec_rule')
    .replace(/[^a-zA-Z0-9_]/g, '_').replace(/^([0-9])/, '_$1').replace(/_+/g, '_').replace(/^_+|_+$/g, '') || 'spec_rule';
  const ruleText = String(node.human_layer?.raw_notes || node.ai_explanation || 'rule').replace(/\s+/g, ' ').slice(0, 120);
  const inlineLean = _extractInlineLeanCode(ruleText) || _extractInlineLeanCode(node.human_layer?.raw_notes || '');
  const explicitLean = String(opts.lean_code || '').trim();
  const existing = String((node.tri_modal && node.tri_modal.lean_code) || '').trim();
  const isLegacyStub = /def\s+[A-Za-z0-9_']+\s*:\s*Prop\s*:=\s*True\b/.test(existing);
  let leanSpec = explicitLean || (!isLegacyStub && existing) || inlineLean;
  const aiCheck = checkAiLogicContradiction(node, opts);
  if (!leanSpec) {
    leanSpec = aiCheck.contradicts
      ? `-- AI Logic Contradiction Detected: ${aiCheck.reason}\n-- Source Rule: ${ruleText}\ntheorem ${rawSym}_contradiction (P : Prop) (h_pos : P) (h_neg : ¬ P) : False :=\n  h_neg h_pos`
      : `-- Formalized from AI Logic: ${ruleText}\nstructure ${rawSym}_Spec where\n  precondition : Prop\n  invariant : precondition → Prop\ntheorem ${rawSym}_verified (s : ${rawSym}_Spec) (h_pre : s.precondition) (h_inv : s.invariant h_pre) : s.invariant h_pre := by\n  exact h_inv`;
  }
  node.tri_modal.lean_code = leanSpec;
  node.lean_code = leanSpec;
  node.human_logic = String(node.human_logic || node.tri_modal.human_text || ruleText);
  if (typeof synthesizeAiLogicBridge === 'function') {
    const bridged = synthesizeAiLogicBridge(node.tri_modal.human_text || ruleText, leanSpec, node.human_layer?.summary);
    node.tri_modal.ai_logic = aiCheck.contradicts ? `[AI Logic Contradicts: ${aiCheck.reason}] ${bridged}` : bridged;
    node.ai_logic = node.tri_modal.ai_logic;
    node.cognitive.ai_understanding = node.tri_modal.ai_logic;
  }
  verifyNodeLeanAndAiLogic(node, opts);
  return leanSpec;
}

function buildMicroNodeSummaryHtml(node) {
  if (!node) return '';
  ensureV32NodeFields(node);
  const usedByLen = (node.connectors?.used_by || node.topology?.inputs_from || []).length;
  const usesLen = (node.connectors?.uses || node.topology?.outputs_to || node.ai_layer?.edges || []).length;
  const fnName = node.human_layer?.summary || node.title || node.id;
  const ptr = node.ai_layer?.source_pointer || node.raw_immutable?.source_artifact || 'Local Input';
  const aiGoal = String(node.tri_modal?.ai_logic || node.ai_explanation || node.story_meaning?.plain_meaning || 'Pending analysis').replace(/\s+/g, ' ').slice(0, 110);
  const builtToDo = String(node.story_meaning?.logic_flow || node.human_layer?.raw_notes || node.contents || 'Define rule or function behavior').replace(/\s+/g, ' ').slice(0, 110);
  const ioStr = `${usedByLen} in -> ${usesLen} out`;
  const fnPtr = `${ptr} · ${fnName}()`;
  node.micro_summary = { ai_goal: aiGoal, built_to_do: builtToDo, inputs_outputs: ioStr, fn_code_pointer: fnPtr };
  return `<div class="micro-summary-grid">
    <div><strong>AI Goal:</strong> ${escapeHtml(aiGoal)}</div>
    <div><strong>Built to Do:</strong> ${escapeHtml(builtToDo)}</div>
    <div><strong>Inputs &amp; Outputs:</strong> ${escapeHtml(ioStr)}</div>
    <div><strong>Code Pointer:</strong> <code>${escapeHtml(fnPtr)}</code></div>
  </div>`;
}

function pauseForCoThought(node, situationQuestion = '') {
  if (!node) return null;
  ensureV32NodeFields(node);
  const q = String(situationQuestion || '').trim() || (typeof synthesizeSituationQuestion === 'function' ? synthesizeSituationQuestion(node) : '') || '';
  node.stage_state = 'STAGED_CO_THOUGHT';
  node.lifecycle_state = 'STAGED_CO_THOUGHT';
  node.sub_state = 'CO_THINKING_PAUSE';
  node.lean_locked = true;
  node.resolved = false;
  node.question_answered = false;
  if (q) {
    node.question = q;
    node.active_question = q;
    if (node.cognitive) node.cognitive.active_question = q;
  }
  const partialDeduction = `[Partial Deduction · Co-Thought Pause] ${node.ai_explanation || node.human_layer?.raw_notes || humanizeSymbolName(node.human_layer?.summary || node.id)}`;
  node.tri_modal.ai_logic = partialDeduction.slice(0, 420);
  node.cognitive.ai_understanding = node.tri_modal.ai_logic;
  synthesizeLeanDraftForNode(node);
  if (!Array.isArray(node.state_trace)) node.state_trace = [];
  node.state_trace.push({ ts: new Date().toISOString(), from: 'RAW_INTAKE', to: 'STAGED_CO_THOUGHT', trigger: 'co_thinking_pause', drift: false });
  node.state_trace = node.state_trace.slice(-25);
  computeLiveUrgency(node);
  touchNodeSyncMeta(node, 'co_thought_pause', { action: 'co_thought_pause', summary: `Paused for co-thought (${node.question ? '§9 question' : 'ambiguity'})` });
  return node;
}

function resolveCoThoughtPause(nodeOrId, resolutionNote = '', trigger = 'co_thought_resolved') {
  const node = typeof nodeOrId === 'string' ? state.nodes.find(n => n.id === nodeOrId) : nodeOrId;
  if (!node) return null;
  ensureV32NodeFields(node);
  const cleanNote = String(resolutionNote || '').trim();
  if (cleanNote && !String(node.human_notes || '').includes(cleanNote)) {
    const entry = `✅ Approved Decision: ${cleanNote}`;
    node.human_notes = node.human_notes ? `${node.human_notes.trim()}\n${entry}` : entry;
    node.tri_modal.human_text = node.human_notes;
    node.cognitive.human_intent_notes = node.human_notes.split(/\n+/).filter(Boolean);
  }
  node.lean_locked = false;
  node.stage_state = 'COMMITTED_CODE';
  node.lifecycle_state = 'VERIFIED_DONE';
  node.sub_state = 'HEALTHY';
  node.resolved = true;
  node.question_answered = true;
  node.proposed_resolved = false;
  if (Array.isArray(node.contradicts_ids) && node.contradicts_ids.length) {
    node.resolved_contradicts_ids = Array.from(new Set([...(node.resolved_contradicts_ids || []), ...node.contradicts_ids]));
    node.contradicts_ids = [];
  }
  if (node.conflict_reason) {
    node.resolved_conflict_reason = node.conflict_reason;
    node.conflict_reason = null;
  }
  if (node.ai_layer) node.ai_layer.connector_alert = null;
  node.question = '';
  node.active_question = '';
  if (node.cognitive) node.cognitive.active_question = '';
  node.verify_emotion.status = 'PASS';
  node.ai_layer.status = 'healthy';
  synthesizeLeanDraftForNode(node);
  if (node.tri_modal && node.tri_modal.lean_code && node.tri_modal.lean_status !== 'verified') {
    node.tri_modal.lean_status = 'draft';
  }
  if (!Array.isArray(node.state_trace)) node.state_trace = [];
  node.state_trace.push({ ts: new Date().toISOString(), from: 'STAGED_CO_THOUGHT', to: 'VERIFIED_DONE', trigger, drift: false });
  node.state_trace = node.state_trace.slice(-25);
  computeLiveUrgency(node);
  touchNodeSyncMeta(node, 'human_zone_input', { action: 'co_thought_resolved', summary: `Unlocked Lean & committed ${node.human_layer?.summary || node.id}` });
  return node;
}

function ingestIdea(input, opts = {}) {
  const isObj = input && typeof input === 'object' && !Array.isArray(input);
  const projectId = (isObj && input.projectId) || opts.projectId || state.active_project_id || 'Auto_Pitcher';
  const roomClusterOpt = (isObj && input.roomCluster) || opts.roomCluster || '';
  const sourceLabel = (isObj && input.source) || opts.source || 'project_ingestion';
  const rawText = typeof input === 'string'
    ? input
    : (isObj && typeof input.text === 'string' ? input.text : (Array.isArray(input) ? input.join('\n') : ''));
  const cleanInput = String(rawText || '').trim();
  if (!cleanInput) return { nodes: [], pausedNodes: [], readyNodes: [] };

  // Zero-Focus-Mutation Invariant: snapshot focus & skip state before ingestion
  const beforeFocus = state.active_focus || null;
  const beforeActiveNodeId = state.activeFocusNodeId || null;
  const beforeFocusNodeId = state.focusNodeId || null;
  const beforePinned = state.zone_pinned_id || null;
  const beforeTemp = state.temp_focus_id || null;
  const beforeZoneTemp = state.zone_temp_focus_id || null;
  const beforeSkipped = Array.isArray(state.skipped_node_ids) ? state.skipped_node_ids.slice() : [];
  let beforeLsPinned = null;
  let beforeLsTemp = null;
  try {
    beforeLsPinned = localStorage.getItem('exocortex_zone_pinned_id');
    beforeLsTemp = localStorage.getItem('exocortex_zone_temp_focus_id');
  } catch (_) {}

  const anchorNode = persistRawAnchor(cleanInput, sourceLabel);
  if (anchorNode) {
    ensureV32NodeFields(anchorNode);
    anchorNode.project_id = projectId;
    anchorNode.raw_immutable = Object.freeze({
      raw_text: cleanInput,
      source_artifact: sourceLabel,
      content_hash: sha256Sync(cleanInput)
    });
  }

  const storyItems = Array.isArray(input)
    ? input.map((seg, idx) => ({ id: `seg-${idx + 1}`, title: synthesizeIdeaTitle(String(seg || '')), raw_text: String(seg || ''), kind: 'task', room_cluster: roomClusterOpt || 'Story Rules', startOffset: 0, endOffset: String(seg || '').length, question: '' }))
    : (typeof splitDeterministicIdeaUnits === 'function'
        ? splitDeterministicIdeaUnits(cleanInput, { defaultRoom: roomClusterOpt || 'Story Rules' })
        : [{ id: 'item-1', title: synthesizeIdeaTitle(cleanInput), raw_text: cleanInput, kind: 'task', room_cluster: roomClusterOpt || 'Story Rules', startOffset: 0, endOffset: cleanInput.length, question: '' }]);
  const projExisting = getProjectNodes(projectId);
  if (typeof detectStoryBatchContradictions === 'function') {
    detectStoryBatchContradictions(storyItems, projExisting);
  }

  const createdNodes = [];
  const idMap = new Map();
  storyItems.forEach((item, idx) => {
    const nid = `ingest-${Date.now().toString(36)}-${idx + 1}-${Math.random().toString(36).substring(2, 6)}`;
    idMap.set(item.id, nid);
  });

  const existingGoals = projExisting.filter(n => n && n.is_goal && !n.archived && !n.is_ephemeral_focus);
  const roomGoalMap = new Map();
  existingGoals.forEach(g => {
    const rk = String(g.goal_ref || g.room_cluster || '').trim().toLowerCase();
    if (rk && !roomGoalMap.has(rk)) roomGoalMap.set(rk, g);
  });
  let currentBatchGoalNode = null;

  storyItems.forEach((item, idx) => {
    const nid = idMap.get(item.id);
    const isConflict = item.kind === 'conflict' && Boolean(item.conflict_reason);
    const isCode = item.kind === 'function';
    const conflictTargets = (item.contradicts_ids || []).map(sid => idMap.get(sid) || sid).filter(Boolean);
    const rawSegment = String(item.raw_text || cleanInput);
    const startOffset = typeof item.startOffset === 'number' ? item.startOffset : 0;
    const endOffset = typeof item.endOffset === 'number' ? item.endOffset : (startOffset + rawSegment.length);
    const resolvedRoom = roomClusterOpt || item.room_cluster || 'Story Rules';
    const isGoalItem = Boolean(
      item.is_goal ||
      item.kind === 'goal' ||
      /^(?:#{1,6}\s*)?(?:major\s+goal|sub-?goal|goal|objective|milestone)\b\s*[:\-]?/i.test(String(item.title || '').trim()) ||
      /^(?:#{1,6}\s*)?(?:major\s+goal|sub-?goal|goal|objective|milestone)\b\s*[:\-]?/i.test(String(rawSegment || '').trim())
    );
    const explicitGoalRef = (isObj && input.goal_ref) || opts.goal_ref || item.goal_ref || '';
    const goalRef = String(explicitGoalRef || (isGoalItem ? (item.title || resolvedRoom) : resolvedRoom)).trim();
    const matchedParentGoal = (isObj && input.parent_goal_id) || opts.parent_goal_id ||
      (isGoalItem
        ? (currentBatchGoalNode && currentBatchGoalNode.room_cluster === resolvedRoom && !/^(?:#{1,6}\s*)?major\s+goal/i.test(String(item.title || rawSegment || '').trim()) ? currentBatchGoalNode.id : null)
        : ((currentBatchGoalNode && currentBatchGoalNode.room_cluster === resolvedRoom ? currentBatchGoalNode.id : null) ||
           (roomGoalMap.get(goalRef.toLowerCase())?.id || roomGoalMap.get(resolvedRoom.toLowerCase())?.id || null)));

    const node = {
      id: nid, node_id: nid, project_id: projectId,
      node_type: isConflict ? 'frustration' : (isCode ? 'code_unit' : 'task'),
      raw_parent_id: anchorNode ? anchorNode.id : null,
      type: isConflict ? 'claim' : (isCode ? 'function' : 'task'),
      room_cluster: resolvedRoom,
      is_goal: isGoalItem,
      goal_ref: goalRef,
      parent_goal_id: matchedParentGoal,
      stage_state: 'RAW_INTAKE', lean_locked: false,
      question: isConflict ? `Contradiction on "${item.title}": ${item.conflict_reason} — which rule should win?` : (item.question || ''),
      ai_explanation: rawSegment, human_notes: isConflict ? `⚠️ CONTRADICTION: ${item.conflict_reason}` : '',
      projected_issues: isConflict ? [item.conflict_reason] : [],
      conflict_reason: item.conflict_reason || null, contradicts_ids: conflictTargets,
      raw_immutable: Object.freeze({ raw_text: rawSegment, source_artifact: `${sourceLabel}#${idx + 1}`, content_hash: sha256Sync(rawSegment) }),
      docMemoryRef: { docId: sourceLabel, sectionId: `sec-${startOffset}-${endOffset}`, sectionTitle: `${resolvedRoom} · ${item.title || nid}`, startOffset, endOffset, pointerLabel: `📄 §${startOffset}-${endOffset}` },
      human_layer: { summary: item.title || synthesizeIdeaTitle(rawSegment), raw_notes: rawSegment, spatial_pos: { x: 140 + idx * 290, y: 160 + (isConflict ? 40 : 0), z: 0 }, manual_override_lock: false },
      ai_layer: { room_cluster: resolvedRoom, source_pointer: `${sourceLabel}:${startOffset}-${endOffset}`, code_snippet: isCode ? rawSegment : '', status: isConflict ? 'spec_conflict' : 'healthy', foreground_urgency: isConflict ? 3 : 2, helper_notes: item.conflict_reason || rawSegment, edges: conflictTargets.slice(), connector_alert: isConflict ? `⚠️ Contradiction: ${item.conflict_reason}` : null }
    };
    ensureV32NodeFields(node);
    const itemLeanOpts = {
      lean_code: (isObj && input.lean_code) || opts.lean_code || item.lean_code || '',
      ai_logic: (isObj && input.ai_logic) || opts.ai_logic || item.ai_logic || '',
      ai_logic_contradicts: Boolean((isObj && input.ai_logic_contradicts) || opts.ai_logic_contradicts || item.ai_logic_contradicts)
    };
    synthesizeLeanDraftForNode(node, itemLeanOpts);
    state.nodes.push(node);
    createdNodes.push(node);
    if (isGoalItem) {
      currentBatchGoalNode = node;
      roomGoalMap.set(resolvedRoom.toLowerCase(), node);
      roomGoalMap.set(goalRef.toLowerCase(), node);
    }
  });

  for (let k = 0; k < storyItems.length - 1; k++) {
    if (storyItems[k].seqGroupId && storyItems[k].seqGroupId === storyItems[k + 1].seqGroupId) {
      const cNode = createdNodes[k], nNode = createdNodes[k + 1];
      if (cNode && nNode && !cNode.ai_layer.edges.includes(nNode.id)) {
        cNode.ai_layer.edges.push(nNode.id);
        cNode.topology.outputs_to.push(nNode.id);
        nNode.topology.inputs_from.push(cNode.id);
      }
    }
  }

  const allProj = getProjectNodes(projectId);
  createdNodes.forEach(a => {
    const sigA = `${a.human_layer?.summary || ''} ${a.human_layer?.raw_notes || ''}`.toLowerCase();
    allProj.forEach(b => {
      if (a.id === b.id || isDisjointLocked(a.id, b.id)) return;
      const bTitle = String(b.human_layer?.summary || '').trim().toLowerCase();
      if (bTitle.length >= 5 && sigA.includes(bTitle) && !a.ai_layer.edges.includes(b.id)) {
        a.ai_layer.edges.push(b.id);
      }
    });
    ensureV32NodeFields(a);
  });

  analyzeAllNodesUrgency({ skipRender: true });
  const pausedNodes = [];
  const readyNodes = [];
  createdNodes.forEach(node => {
    const sitQ = node.question || (typeof synthesizeSituationQuestion === 'function' ? synthesizeSituationQuestion(node) : '');
    const needsCoThought = Boolean(
      sitQ ||
      node.conflict_reason ||
      (Array.isArray(node.projected_issues) && node.projected_issues.length > 0) ||
      ['broken', 'spec_conflict'].includes(node.ai_layer?.status)
    );
    if (needsCoThought) {
      pauseForCoThought(node, sitQ || `Confirm intended rule and edge cases for "${humanizeSymbolName(node.human_layer?.summary || node.id)}" before committing Lean code.`);
      pausedNodes.push(node);
    } else {
      readyNodes.push(node);
    }
  });

  const beforeSticky = state.sticky_focus ? { ...state.sticky_focus } : null;
  const beforeLens = state.room_screen_lens;

  analyzeAllNodesUrgency({ skipRender: true });
  if (typeof computeSummationMajorGoal === 'function') {
    computeSummationMajorGoal(projectId);
  }
  if (typeof syncProjectSpaceChartAndGoalRooms === 'function') {
    syncProjectSpaceChartAndGoalRooms(projectId);
  }
  // Auto-refresh room logic & urgency stats without manual button clicks
  (state.goal_rooms || []).filter(r => !r.project_id || r.project_id === projectId).forEach(rm => {
    if (typeof temp_focus_room_and_goal_resolution === 'function') {
      temp_focus_room_and_goal_resolution(rm.room_id, {}, false, state);
    }
    if (typeof computeGoalRoomUrgencyStats === 'function') {
      computeGoalRoomUrgencyStats(rm, getProjectNodes(projectId));
    }
  });

  // Zero-Focus-Mutation Invariant: restore focus & skip state untouched
  state.active_focus = beforeFocus;
  state.activeFocusNodeId = beforeActiveNodeId;
  state.focusNodeId = beforeFocusNodeId;
  state.zone_pinned_id = beforePinned;
  state.temp_focus_id = beforeTemp;
  state.zone_temp_focus_id = beforeZoneTemp;
  state.skipped_node_ids = beforeSkipped;
  if (beforeSticky) state.sticky_focus = beforeSticky;
  if (beforeLens) state.room_screen_lens = beforeLens;
  try {
    if (beforeLsPinned === null) localStorage.removeItem('exocortex_zone_pinned_id');
    else localStorage.setItem('exocortex_zone_pinned_id', beforeLsPinned);
    if (beforeLsTemp === null) localStorage.removeItem('exocortex_zone_temp_focus_id');
    else localStorage.setItem('exocortex_zone_temp_focus_id', beforeLsTemp);
  } catch (_) {}

  if (!opts.skipSync && typeof syncState === 'function') syncState();
  if (!opts.skipRender) {
    if (typeof scheduleRender === 'function') scheduleRender('auto_ingest_pipeline');
    else if (typeof renderAll === 'function') renderAll();
  }
  return { anchorNode, nodes: createdNodes, pausedNodes, readyNodes };
}

function ingestAndAnalyzeProject(input, opts = {}) {
  return ingestIdea(input, opts);
}

// V3.6 SPACE CHART, OVERLAPPING GOAL ROOMS & TEMP FOCUS ROOM RESOLUTION (WO-EXOCORTEX-V3.6-SPACE-ROOMS-20261125)
function _spaceTokenSet(text) {
  const stop = new Set(['that', 'this', 'with', 'from', 'into', 'when', 'then', 'must', 'have', 'will', 'should', 'could', 'would', 'there', 'their', 'about', 'which', 'where', 'what', 'like']);
  return new Set(
    String(text || '').toLowerCase().split(/[^a-z0-9_]+/).filter(w => w.length >= 3 && !stop.has(w))
  );
}

function _extractSpaceRefs(text) {
  const s = String(text || '');
  const trackerRefs = Array.from(new Set(s.match(/\b(?:WO-[A-Z0-9._-]+|ISSUE-\d+|JIRA-\d+|TICKET-\d+|TRACKER:[A-Za-z0-9_-]+|#\d{2,})\b/gi) || [])).map(x => x.toUpperCase());
  const codeRefs = Array.from(new Set(s.match(/\b[A-Za-z0-9_/-]+\.(?:js|ts|gs|py|lean|json|html|css)\b|\b[a-z][A-Za-z0-9_]{2,}\(\)/g) || [])).map(x => x.toLowerCase());
  return { trackerRefs, codeRefs };
}

function _computeTextRelevance(aText, bText, trackerList = [], codeList = []) {
  const tA = _spaceTokenSet(aText), tB = _spaceTokenSet(bText);
  let inter = 0;
  tA.forEach(w => { if (tB.has(w)) inter++; });
  const union = tA.size + tB.size - inter;
  const lexical = union > 0 ? inter / union : 0;
  const rA = _extractSpaceRefs(aText), rB = _extractSpaceRefs(bText);
  const sharedTrackers = rA.trackerRefs.filter(t => rB.trackerRefs.includes(t)).length;
  const sharedCode = rA.codeRefs.filter(c => rB.codeRefs.includes(c)).length;
  let externalBoost = 0;
  const lowerA = String(aText || '').toLowerCase(), lowerB = String(bText || '').toLowerCase();
  trackerList.forEach(tr => {
    const key = String(tr?.id || tr?.title || tr || '').toLowerCase();
    if (key.length >= 3 && lowerA.includes(key) && lowerB.includes(key)) externalBoost += 0.25;
  });
  codeList.forEach(cd => {
    const key = String(cd?.name || cd?.path || cd?.symbol || cd || '').toLowerCase();
    if (key.length >= 3 && lowerA.includes(key) && lowerB.includes(key)) externalBoost += 0.25;
  });
  return Math.min(1, Number((lexical * 0.65 + Math.min(0.45, sharedTrackers * 0.25 + sharedCode * 0.25) + Math.min(0.35, externalBoost)).toFixed(4)));
}

function computePairwiseSpaceCloseness(nodes = [], attachments = {}) {
  const trackerList = Array.isArray(attachments?.tracker_entries) ? attachments.tracker_entries : [];
  const codeList = Array.isArray(attachments?.code_items) ? attachments.code_items : [];
  const matrix = new Map();
  nodes.forEach(n => matrix.set(n.id, new Map()));
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i], b = nodes[j];
      const textA = `${a.title || ''} ${a.raw_immutable?.text || a.human_logic || ''}`;
      const textB = `${b.title || ''} ${b.raw_immutable?.text || b.human_logic || ''}`;
      let score = _computeTextRelevance(textA, textB, trackerList, codeList);
      if (a.room_cluster && b.room_cluster && a.room_cluster === b.room_cluster) {
        score = Math.min(1, Number((score + 0.18).toFixed(4)));
      }
      matrix.get(a.id).set(b.id, score);
      matrix.get(b.id).set(a.id, score);
    }
  }
  return matrix;
}

function computeSpan3D(items = [], zRange = [0, 0]) {
  const valid = (Array.isArray(items) ? items : []).filter(it => it && (it.coords_2d || (it.human_layer && it.human_layer.spatial_pos)));
  if (!valid.length) {
    const z0 = Array.isArray(zRange) ? Number(zRange[0] || 0) : Number(zRange || 0);
    const z1 = Array.isArray(zRange) ? Number(zRange[1] ?? z0) : z0;
    return [[60, 240], [60, 156], [z0, z1]];
  }
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  valid.forEach(it => {
    const p = it.coords_2d || it.human_layer.spatial_pos;
    const x = Number(p.x || 0), y = Number(p.y || 0);
    const z = typeof p.z === 'number' ? p.z : (Array.isArray(zRange) ? Number(zRange[0] || 0) : 0);
    const w = Number(it.width || 180), h = Number(it.height || 96);
    if (x < minX) minX = x;
    if (x + w > maxX) maxX = x + w;
    if (y < minY) minY = y;
    if (y + h > maxY) maxY = y + h;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  });
  if (Array.isArray(zRange) && zRange.length === 2) {
    minZ = Number(zRange[0]);
    maxZ = Number(zRange[1]);
  }
  return [[Math.round(minX), Math.round(maxX)], [Math.round(minY), Math.round(maxY)], [Math.round(minZ), Math.round(maxZ)]];
}

function computeGoalRoomUrgencyStats(room, nodes = []) {
  const memberIds = new Set(room.contained_node_ids || []);
  const members = nodes.filter(n => n && memberIds.has(n.id));
  const roomLean = (room.resolution_artifact && room.resolution_artifact.lean_proof_check) || { status: 'UNCHECKED', errors: [] };
  const isApproved = room.status === 'APPROVED_COMMITTED';
  const hasRoomLeanFail = roomLean.status === 'FAILED' || (Array.isArray(roomLean.errors) && roomLean.errors.length > 0);

  if (!members.length) {
    const emptyUrg = isApproved && !hasRoomLeanFail ? 1 : (hasRoomLeanFail ? 9 : 5);
    room.urgency_score = emptyUrg;
    room.room_urgency_stats = {
      urgency_score: emptyUrg, max_urgency: emptyUrg, mean_urgency: emptyUrg,
      failed_lean_count: hasRoomLeanFail ? 1 : 0, unapproved_count: isApproved ? 0 : 1,
      has_attached_ai_lean_logic: Boolean(room.resolution_artifact && (room.resolution_artifact.ai_logic || roomLean.status !== 'UNCHECKED')),
      drivers: hasRoomLeanFail ? ['Room Lean verification failed'] : (isApproved ? ['Approved & verified'] : ['Provisional unapproved Goal Room'])
    };
    return room.room_urgency_stats;
  }

  let failedLean = 0, unapproved = 0, contradictionCount = 0, aiLogicAttachedCount = 0;
  const unboundIfSet = new Set();
  const drivers = [];
  members.forEach(n => {
    ensureV32NodeFields(n);
    const nodeUnbound = Array.isArray(n.logic_contract?.unbound_ifs) ? n.logic_contract.unbound_ifs : [];
    nodeUnbound.forEach(u => { if (u) unboundIfSet.add(String(u)); });
    if (isPlainIdeaNode(n) && nodeUnbound.length === 0) stripPlainIdeaUrgency(n);
    const lcStatus = n.lean_check?.status || 'UNCHECKED';
    if (lcStatus === 'FAILED' || n.tri_modal?.lean_status === 'lean_logic_fail') failedLean++;
    if (n.tri_modal?.lean_status === 'ai_logic_contradicts' || (Array.isArray(n.contradicts_ids) && n.contradicts_ids.length > 0)) contradictionCount++;
    if (n.ai_logic || n.tri_modal?.ai_logic) aiLogicAttachedCount++;
    if (!n.approved && !isApproved) unapproved++;
  });

  const unboundIfItems = Array.from(unboundIfSet);
  if (hasRoomLeanFail) failedLean = Math.max(1, failedLean);
  const pendingCoThoughtCount = members.filter(n => Boolean(n.lean_locked && n.sub_state === 'CO_THINKING_PAUSE') || Boolean(n.question && !n.resolved)).length;
  let roomUrgency = 1;
  if (failedLean > 0 || contradictionCount > 0) {
    roomUrgency = Math.min(10, 7 + Math.min(3, failedLean + contradictionCount));
    if (failedLean > 0) drivers.push(`${failedLean} Lean verification failure(s)`);
    if (contradictionCount > 0) drivers.push(`${contradictionCount} AI/logic contradiction(s)`);
    if (unboundIfItems.length > 0) drivers.push(`Missing IF input(s) on implied path: ${unboundIfItems.slice(0, 3).join(', ')}`);
  } else if (unboundIfItems.length > 0) {
    roomUrgency = Math.max(roomUrgency, Math.min(8, 5 + Math.min(3, unboundIfItems.length)));
    drivers.push(`Missing IF input(s) on implied path: ${unboundIfItems.slice(0, 3).join(', ')}`);
  } else if (isApproved) {
    roomUrgency = 1;
    drivers.push('APPROVED_COMMITTED & Lean VERIFIED');
  } else if (pendingCoThoughtCount > 0 || room.status === 'TEMP_FOCUS_ROOM') {
    roomUrgency = room.status === 'TEMP_FOCUS_ROOM' ? 4 : 5;
    drivers.push(room.status === 'TEMP_FOCUS_ROOM' ? 'Active TEMP_FOCUS_ROOM awaiting approval' : `${pendingCoThoughtCount} item(s) awaiting co-thought input`);
  } else {
    roomUrgency = 2;
    drivers.push('Sound logic · provisional review ready');
  }
  if (aiLogicAttachedCount > 0) drivers.push(`AI logic attached (${aiLogicAttachedCount}/${members.length})`);

  room.urgency_score = roomUrgency;
  room.room_urgency_stats = {
    urgency_score: roomUrgency, max_urgency: roomUrgency, mean_urgency: roomUrgency,
    failed_lean_count: failedLean, contradiction_count: contradictionCount, unapproved_count: unapproved,
    unbound_if_count: unboundIfItems.length, unbound_ifs: unboundIfItems,
    has_attached_ai_lean_logic: aiLogicAttachedCount > 0 || Boolean(room.resolution_artifact && room.resolution_artifact.ai_logic),
    drivers
  };
  return room.room_urgency_stats;
}

function computeSpaceChartCoords2D(nodes = [], goalRooms = [], closenessMatrix = new Map()) {
  if (!nodes.length) return;
  const roomIndexById = new Map();
  goalRooms.forEach((rm, idx) => {
    rm.layer_index = idx;
    rm.z = idx;
    roomIndexById.set(rm.room_id, idx);
  });

  const clusterGroups = [];
  const visited = new Set();
  const sortedNodes = nodes.slice().sort((a, b) => String(a.id).localeCompare(String(b.id)));
  sortedNodes.forEach(seed => {
    if (visited.has(seed.id)) return;
    const group = [seed];
    visited.add(seed.id);
    const queue = [seed];
    while (queue.length) {
      const cur = queue.shift();
      sortedNodes.forEach(cand => {
        if (visited.has(cand.id)) return;
        const rel = closenessMatrix.get(cur.id)?.get(cand.id) || 0;
        const sameRoom = cur.room_cluster && cand.room_cluster && cur.room_cluster === cand.room_cluster && !cur.unaligned_ambiguous_flag && !cand.unaligned_ambiguous_flag;
        if (rel >= 0.25 || (sameRoom && rel >= 0.12)) {
          visited.add(cand.id);
          group.push(cand);
          queue.push(cand);
        }
      });
    }
    clusterGroups.push(group);
  });

  const BASE_X = 140, BASE_Y = 140, CLUSTER_STEP_X = 520, CLUSTER_STEP_Y = 380;
  const placedBoxes = [];
  const overlapsExisting = (cx, cy) => placedBoxes.some(b => Math.abs(b.x - cx) < 235 && Math.abs(b.y - cy) < 135);

  clusterGroups.forEach((group, cIdx) => {
    const col = cIdx % 3;
    const row = Math.floor(cIdx / 3);
    const anchorX = BASE_X + col * CLUSTER_STEP_X;
    const anchorY = BASE_Y + row * CLUSTER_STEP_Y;

    const collapsedId = group.length > 1 ? `cluster-${cIdx + 1}-${group[0].id.slice(0, 8)}` : null;
    const constituentIds = group.map(g => g.id);
    const constituentRawImmutables = group.map(g => g.raw_immutable).filter(Boolean);

    group.forEach((n, mIdx) => {
      const memberships = Array.isArray(n.room_memberships) ? n.room_memberships : [];
      const primaryRoomId = memberships[0]?.room_id || null;
      const zLayer = n.unaligned_ambiguous_flag ? -1 : (primaryRoomId && roomIndexById.has(primaryRoomId) ? roomIndexById.get(primaryRoomId) : 0);

      let dx = (mIdx % 2) * 240;
      let dy = Math.floor(mIdx / 2) * 140;
      let x = Math.max(60, Math.round(anchorX + dx));
      let y = Math.max(60, Math.round(anchorY + dy));
      let guard = 0;
      while (overlapsExisting(x, y) && guard < 36) {
        guard++;
        const ring = Math.ceil(guard / 4);
        const angleIdx = guard % 4;
        x = Math.max(60, Math.round(anchorX + dx + (angleIdx % 2 === 0 ? 1 : -1) * ring * 125));
        y = Math.max(60, Math.round(anchorY + dy + Math.floor(angleIdx / 2) * ring * 75));
      }
      placedBoxes.push({ x, y });

      n.coords_2d = { x, y, z: zLayer };
      n.coords_3d = { x, y, z: zLayer };
      n.span_3d = [[x, x + 180], [y, y + 96], [zLayer, zLayer]];
      if (!n.human_layer) n.human_layer = {};
      n.human_layer.spatial_pos = { x, y, z: zLayer };
      if (n.webLayout) { n.webLayout.x = x; n.webLayout.y = y; }
      (n.room_memberships || []).forEach(m => {
        if (roomIndexById.has(m.room_id)) m.layer_z = roomIndexById.get(m.room_id);
      });

      if (collapsedId) {
        n.collapsed_cluster_id = collapsedId;
        n.is_cluster_representative = mIdx === 0;
        if (mIdx === 0) {
          n.constituent_node_ids = constituentIds;
          n.constituent_raw_immutables = constituentRawImmutables;
        }
      } else {
        n.collapsed_cluster_id = null;
        n.is_cluster_representative = true;
      }
    });
  });

  goalRooms.forEach((rm, idx) => {
    const memberSet = new Set(rm.contained_node_ids || []);
    const rmNodes = nodes.filter(n => memberSet.has(n.id));
    rm.span_3d = computeSpan3D(rmNodes, [idx, idx]);
    const hasFeedsLinks = Array.isArray(rm.in_room_logical_links) && rm.in_room_logical_links.some(l => l && l.relation === 'FEEDS');
    if (hasFeedsLinks) return;
    rm.in_room_logical_links = [];
    const ordered = rmNodes.slice().sort((a, b) => {
      const sa = Number(a.docMemoryRef?.startOffset ?? a.seqIndex ?? 0);
      const sb = Number(b.docMemoryRef?.startOffset ?? b.seqIndex ?? 0);
      if (sa !== sb) return sa - sb;
      return String(a.id).localeCompare(String(b.id));
    });
    for (let i = 0; i < ordered.length - 1; i++) {
      const a = ordered[i], b = ordered[i + 1];
      const rel = closenessMatrix.get(a.id)?.get(b.id) || 0;
      if (Boolean(a.seqGroupId && b.seqGroupId && a.seqGroupId === b.seqGroupId) || rel >= 0.15 || a.is_goal) {
        rm.in_room_logical_links.push({ from_id: a.id, to_id: b.id, order_index: i + 1, relation: a.is_goal ? 'goal_to_step' : 'sequential_step' });
      }
    }
  });
}

function _clusterSpaceNodesAndRooms(createdNodes, attachments, closenessMatrix, gs) {
  const roomMap = new Map();
  const makeRoomId = (title) => `room-${String(title || 'general').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'general'}`;
  const getOrCreateRoom = (goalTitle) => {
    const rid = makeRoomId(goalTitle);
    if (!roomMap.has(rid)) {
      roomMap.set(rid, {
        room_id: rid, goal_title: String(goalTitle || 'General Goal'), status: 'PROVISIONAL_UNAPPROVED',
        contained_node_ids: [], shared_node_ids: [], matched_code_refs: [], matched_tracker_refs: [],
        room_urgency_stats: { max_urgency: 1, mean_urgency: 1, failed_lean_count: 0, unapproved_count: 0 },
        resolution_artifact: { human_logic: '', ai_logic: '', lean_proof_check: { status: 'UNCHECKED', errors: [], symbols: [] }, approved_at: null }
      });
    }
    return roomMap.get(rid);
  };

  createdNodes.forEach(n => {
    ensureV32NodeFields(n);
    const rawStr = String(n.raw_immutable?.text || n.human_logic || n.human_layer?.raw_notes || '').trim();
    if (!n.ai_logic) n.ai_logic = `AI Check (${n.node_type || 'idea'}): ${synthesizeIdeaTitle(rawStr)}`;
    if (n.tri_modal) n.tri_modal.ai_logic = n.ai_logic;
    if (!n.lean_check || n.lean_check.status === 'UNCHECKED') synthesizeLeanDraftForNode(n, { lean_code: n.lean_code || '' });
    if (isPlainIdeaNode(n) && !(Array.isArray(n.logic_contract?.unbound_ifs) && n.logic_contract.unbound_ifs.length > 0)) stripPlainIdeaUrgency(n);

    const peers = createdNodes.filter(m => m.id !== n.id);
    const maxPeerRel = peers.reduce((best, m) => Math.max(best, closenessMatrix.get(n.id)?.get(m.id) || 0), 0);
    const hasExplicitRoom = Boolean(n.room_cluster && !['General Goal', 'Unclustered', ''].includes(String(n.room_cluster).trim()));
    if (/\b(?:maybe|tbd|unclear|ambiguous|unknown|\?\?\?)\b/i.test(rawStr) && maxPeerRel < 0.15 && !hasExplicitRoom) {
      n.unaligned_ambiguous_flag = true;
      n.room_memberships = [];
      n.room_frames = {};
      return;
    }
    n.unaligned_ambiguous_flag = false;
    const primaryRoom = getOrCreateRoom(n.room_cluster || 'General Goal');
    primaryRoom.contained_node_ids.push(n.id);
    const role = n.is_goal ? 'goal_anchor' : (n.node_type === 'analogy' ? 'analogy_bridge' : 'member');
    const frameTranslation = `[${primaryRoom.goal_title}] ${role}: ${synthesizeIdeaTitle(rawStr)}`;
    n.room_frames = n.room_frames || {};
    n.room_frames[primaryRoom.room_id] = frameTranslation;
    n.room_memberships = [{ room_id: primaryRoom.room_id, relevance_score: 1.0, role_in_room: role, frame_translation: frameTranslation, layer_z: roomMap.size - 1 }];
  });

  const roomsList = Array.from(roomMap.values());
  if (roomsList.length > 1) {
    createdNodes.forEach(n => {
      if (n.unaligned_ambiguous_flag) return;
      const nText = `${n.title || ''} ${n.raw_immutable?.text || ''}`;
      roomsList.forEach((rm, rIdx) => {
        if (rm.contained_node_ids.includes(n.id)) return;
        const rmNodes = createdNodes.filter(m => rm.contained_node_ids.includes(m.id));
        const maxRel = rmNodes.reduce((best, m) => Math.max(best, closenessMatrix.get(n.id)?.get(m.id) || 0), 0);
        const titleMatch = _computeTextRelevance(nText, rm.goal_title, attachments?.tracker_entries || [], attachments?.code_items || []);
        const crossScore = Math.max(maxRel, titleMatch);
        if (crossScore >= 0.25) {
          rm.contained_node_ids.push(n.id);
          if (!rm.shared_node_ids.includes(n.id)) rm.shared_node_ids.push(n.id);
          const frameTranslation = `[${rm.goal_title}] shared_intersection (${Math.round(crossScore * 100)}%): ${synthesizeIdeaTitle(nText)}`;
          n.room_frames = n.room_frames || {};
          n.room_frames[rm.room_id] = frameTranslation;
          n.room_memberships.push({ room_id: rm.room_id, relevance_score: Number(crossScore.toFixed(3)), role_in_room: 'shared_intersection', frame_translation: frameTranslation, layer_z: rIdx });
          const primaryRoom = roomMap.get(n.room_memberships[0]?.room_id);
          if (primaryRoom && !primaryRoom.shared_node_ids.includes(n.id)) primaryRoom.shared_node_ids.push(n.id);
        }
      });
    });
  }

  const trackerEntries = Array.isArray(attachments?.tracker_entries) ? attachments.tracker_entries : [];
  const codeItems = Array.isArray(attachments?.code_items) ? attachments.code_items : [];
  roomsList.forEach(rm => {
    const rmText = [rm.goal_title, ...rm.contained_node_ids.map(id => createdNodes.find(n => n.id === id)?.raw_immutable?.text || '')].join(' ');
    codeItems.forEach(ci => {
      const s = _computeTextRelevance(rmText, `${ci.name || ''} ${ci.path || ''} ${ci.summary || ci.text || ''}`, trackerEntries, codeItems);
      if (s >= 0.15) rm.matched_code_refs.push({ ref: ci.path || ci.name || ci, relevance_score: s });
    });
    trackerEntries.forEach(tr => {
      const s = _computeTextRelevance(rmText, `${tr.id || ''} ${tr.title || ''} ${tr.summary || tr.text || ''}`, trackerEntries, codeItems);
      if (s >= 0.15) rm.matched_tracker_refs.push({ ref: tr.id || tr.title || tr, relevance_score: s });
    });
    rm.matched_code_refs.sort((a, b) => b.relevance_score - a.relevance_score);
    rm.matched_tracker_refs.sort((a, b) => b.relevance_score - a.relevance_score);
  });

  computeSpaceChartCoords2D(createdNodes, roomsList, closenessMatrix);

  const newRoomEdges = [];
  for (let i = 0; i < roomsList.length; i++) {
    for (let j = i + 1; j < roomsList.length; j++) {
      const rA = roomsList[i], rB = roomsList[j];
      const sharedIds = (rA.contained_node_ids || []).filter(id => (rB.contained_node_ids || []).includes(id));
      if (sharedIds.length > 0) {
        const avgW = sharedIds.reduce((acc, id) => {
          const nd = createdNodes.find(n => n.id === id);
          const m = (nd?.room_memberships || []).find(x => x.room_id === rB.room_id);
          return acc + (m ? m.relevance_score : 0.5);
        }, 0) / sharedIds.length;
        newRoomEdges.push({ from_room_id: rA.room_id, to_room_id: rB.room_id, flow_type: 'SHARED_IDEA_INTERSECTION', shared_node_ids: sharedIds, relevance_weight: Number(avgW.toFixed(3)) });
      }
    }
  }

  roomsList.forEach(rm => computeGoalRoomUrgencyStats(rm, createdNodes));
  roomsList.forEach(rm => {
    const idx = gs.goal_rooms.findIndex(existing => existing.room_id === rm.room_id);
    if (idx >= 0) gs.goal_rooms[idx] = rm;
    else gs.goal_rooms.push(rm);
  });
  newRoomEdges.forEach(edge => {
    if (!gs.web_room_edges.some(e => e.from_room_id === edge.from_room_id && e.to_room_id === edge.to_room_id && e.flow_type === edge.flow_type)) {
      gs.web_room_edges.push(edge);
    }
  });
  return { roomsList, newRoomEdges };
}

function ingest_and_provisional_resolve(raw_input, attachments = {}, graph_state = state) {
  const gs = graph_state || state;
  if (!Array.isArray(gs.nodes)) gs.nodes = [];
  if (!Array.isArray(gs.goal_rooms)) gs.goal_rooms = [];
  if (!Array.isArray(gs.web_room_edges)) gs.web_room_edges = [];

  const isObj = raw_input && typeof raw_input === 'object' && !Array.isArray(raw_input);
  const rawText = typeof raw_input === 'string'
    ? raw_input
    : (isObj && typeof raw_input.text === 'string' ? raw_input.text : (Array.isArray(raw_input) ? raw_input.join('\n') : ''));
  const sourceLabel = (isObj && raw_input.source) || attachments?.source || 'space_ingest';
  const ingestTs = (isObj && raw_input.timestamp) || new Date().toISOString();
  const projectId = (isObj && raw_input.projectId) || attachments?.projectId || gs.active_project_id || 'Auto_Pitcher';

  if (!String(rawText || '').trim()) {
    return { raw_immutable: null, nodes: [], goal_rooms: gs.goal_rooms, web_room_edges: gs.web_room_edges };
  }

  const rawImmutableRecord = Object.freeze({
    text: rawText, raw_text: rawText, source: sourceLabel, source_artifact: sourceLabel,
    timestamp: ingestTs, content_hash: sha256Sync(rawText)
  });

  const units = splitDeterministicIdeaUnits(rawText, {
    defaultRoom: (isObj && raw_input.roomCluster) || attachments?.default_room || 'General Goal',
    sourceRef: rawText
  });

  const createdNodes = [];
  units.forEach((unit, idx) => {
    const nid = `space-node-${Date.now().toString(36)}-${idx + 1}-${Math.random().toString(36).substring(2, 6)}`;
    const nodeType = unit.space_node_type || (unit.kind === 'analogy' ? 'analogy' : (unit.kind === 'rule' ? 'rule' : (unit.kind === 'function' ? 'code_ref' : 'idea')));
    const nodeRawText = String(unit.raw_text || rawText);
    const node = {
      id: nid, node_id: nid, project_id: projectId, node_type: nodeType, type: nodeType,
      room_cluster: unit.room_cluster || 'General Goal', is_goal: Boolean(unit.is_goal),
      approved: false, stage_state: 'STAGED_CO_THOUGHT',
      raw_immutable: Object.freeze({
        text: nodeRawText, raw_text: nodeRawText, source: `${sourceLabel}#${idx + 1}`,
        source_artifact: `${sourceLabel}#${idx + 1}`, timestamp: ingestTs, content_hash: sha256Sync(nodeRawText)
      }),
      human_logic: nodeRawText, ai_logic: `AI Check (${nodeType}): ${unit.title || synthesizeIdeaTitle(nodeRawText)}`,
      lean_check: { status: 'UNCHECKED', errors: [], symbols: [] },
      coords_2d: { x: 180 + idx * 48, y: 180, z: 0 }, coords_3d: { x: 180 + idx * 48, y: 180, z: 0 },
      span_3d: [[180 + idx * 48, 360 + idx * 48], [180, 276], [0, 0]],
      room_memberships: [], room_frames: {},
      docMemoryRef: {
        docId: sourceLabel, sectionId: `sec-${unit.startOffset || 0}-${unit.endOffset || nodeRawText.length}`,
        sectionTitle: unit.title || nid, startOffset: typeof unit.startOffset === 'number' ? unit.startOffset : 0,
        endOffset: typeof unit.endOffset === 'number' ? unit.endOffset : nodeRawText.length,
        pointerLabel: `${sourceLabel}:${unit.startOffset || 0}-${unit.endOffset || nodeRawText.length}`
      },
      human_layer: { summary: unit.title || synthesizeIdeaTitle(nodeRawText), raw_notes: nodeRawText, spatial_pos: { x: 180 + idx * 48, y: 180, z: 0 }, manual_override_lock: false },
      ai_layer: { room_cluster: unit.room_cluster || 'General Goal', source_pointer: `${sourceLabel}:${unit.startOffset || 0}-${unit.endOffset || nodeRawText.length}`, status: 'provisional', foreground_urgency: null, helper_notes: '', edges: [] }
    };
    ensureV32NodeFields(node);
    const itemLeanCode = (isObj && raw_input.lean_code) || unit.lean_code || '';
    synthesizeLeanDraftForNode(node, { lean_code: itemLeanCode, ai_logic_contradicts: Boolean(isObj && raw_input.ai_logic_contradicts) });
    if (node.lean_check.status === 'FAILED') {
      if (node.verify_emotion) node.verify_emotion.status = 'FAIL';
    } else if (!node.approved && node.ai_layer && node.ai_layer.status === 'healthy') {
      node.ai_layer.status = 'provisional';
    }
    if (isPlainIdeaNode(node)) stripPlainIdeaUrgency(node);
    gs.nodes.push(node);
    createdNodes.push(node);
  });

  const closenessMatrix = computePairwiseSpaceCloseness(createdNodes, attachments);
  const { roomsList, newRoomEdges } = _clusterSpaceNodesAndRooms(createdNodes, attachments, closenessMatrix, gs);
  return { raw_immutable: rawImmutableRecord, nodes: createdNodes, goal_rooms: roomsList, web_room_edges: newRoomEdges };
}

function reframeWholeGraphFromRawImmutable(opts = {}, graph_state = state) {
  const gs = graph_state || state;
  const pid = opts.projectId || gs.active_project_id || 'Auto_Pitcher';
  const projNodes = (gs.nodes || []).filter(n => n && (!n.project_id || n.project_id === pid) && !n.is_ephemeral_focus && !n.archived && n.node_type !== 'raw_anchor');
  if (!projNodes.length) {
    return { ok: false, project_id: pid, nodes: [], goal_rooms: [], web_room_edges: [] };
  }

  projNodes.forEach(n => {
    ensureV32NodeFields(n);
    const verbatim = (n.raw_immutable && (n.raw_immutable.text || n.raw_immutable.raw_text)) || n.human_logic || n.human_layer?.raw_notes || '';
    if (!n.raw_immutable || typeof n.raw_immutable !== 'object') {
      n.raw_immutable = Object.freeze({
        text: verbatim, raw_text: verbatim, source: 'reframe_backfill',
        source_artifact: 'reframe_backfill', timestamp: new Date().toISOString(), content_hash: sha256Sync(verbatim)
      });
    } else if (!Object.isFrozen(n.raw_immutable)) {
      try { Object.freeze(n.raw_immutable); } catch (_) {}
    }
    n.human_logic = verbatim;
    if (opts.goal_lens) n.room_cluster = String(opts.goal_lens);
    synthesizeLeanDraftForNode(n, { lean_code: n.lean_code || '' });
    if (isPlainIdeaNode(n) && !(Array.isArray(n.logic_contract?.unbound_ifs) && n.logic_contract.unbound_ifs.length > 0)) stripPlainIdeaUrgency(n);
  });

  gs.goal_rooms = (gs.goal_rooms || []).filter(r => r && r.project_id && r.project_id !== pid);
  gs.web_room_edges = [];

  const codeItems = projNodes.filter(n => ['code_unit', 'code_ref', 'function', 'sheet_table'].includes(n.node_type || n.type)).map(n => ({ name: n.human_layer?.summary || n.title || n.id, path: n.ai_layer?.source_pointer || '', summary: n.ai_explanation || '' }));
  const trackerEntries = projNodes.filter(n => n.node_type === 'tracker_ref' || /\b(?:WO-|ISSUE-|JIRA-|TICKET-)/i.test(n.raw_immutable?.text || '')).map(n => ({ id: n.human_layer?.summary || n.id, title: n.title || '', summary: n.raw_immutable?.text || '' }));
  const attachments = opts.attachments || { tracker_entries: trackerEntries, code_items: codeItems };

  const closenessMatrix = computePairwiseSpaceCloseness(projNodes, attachments);
  const { roomsList, newRoomEdges } = _clusterSpaceNodesAndRooms(projNodes, attachments, closenessMatrix, gs);
  roomsList.forEach(rm => {
    rm.project_id = pid;
    computeGoalRoomUrgencyStats(rm, projNodes);
  });

  if (gs === state && typeof evaluateIfThenPathAndUrgency === 'function') {
    evaluateIfThenPathAndUrgency(pid, { skipRender: true });
  }
  if (gs === state && typeof syncState === 'function' && !opts.skipSync) {
    syncState();
  }
  if (gs === state && typeof renderAll === 'function' && !opts.skipRender) renderAll();
  return { ok: true, project_id: pid, nodes: projNodes, goal_rooms: gs.goal_rooms.filter(r => r && (!r.project_id || r.project_id === pid)), web_room_edges: gs.web_room_edges };
}

function reframe_whole_graph_from_raw_immutable(opts = {}, graph_state = state) {
  return reframeWholeGraphFromRawImmutable(opts, graph_state);
}

function runRoomEmotionAnalysis(roomId) {
  const room = (state.goal_rooms || []).find(r => r.room_id === roomId);
  if (!room) return null;
  const stats = computeGoalRoomUrgencyStats(room, getProjectNodes());
  state.active_focus_room_id = room.room_id;
  if (typeof renderRoomsQueueList === 'function') renderRoomsQueueList();
  if (typeof renderEmotionStoryView === 'function') renderEmotionStoryView();
  return stats;
}

function _anchorFocusRoomNewNodes(room, newNodeSpecs, rooms, gs) {
  const nodes = Array.isArray(gs.nodes) ? gs.nodes : [];
  const created = [];
  const zLayer = typeof room.layer_index === 'number' ? room.layer_index : 0;
  newNodeSpecs.forEach((spec, idx) => {
    const rawStr = typeof spec === 'string' ? spec : String(spec.text || spec.raw_text || spec.human_logic || '');
    if (!rawStr.trim()) return;
    const nid = spec.id || `focus-room-node-${Date.now().toString(36)}-${idx + 1}`;
    const overlapRooms = Array.isArray(spec.shared_room_ids) ? spec.shared_room_ids : [];
    const frameTranslation = `[${room.goal_title}] focus_spawned: ${synthesizeIdeaTitle(rawStr)}`;
    const node = {
      id: nid, node_id: nid, project_id: gs.active_project_id || 'Auto_Pitcher',
      node_type: spec.node_type || 'idea', type: spec.node_type || 'idea',
      room_cluster: room.goal_title, approved: false,
      raw_immutable: Object.freeze({
        text: rawStr, raw_text: rawStr, source: spec.source || `temp_focus_room:${room.room_id}`,
        source_artifact: spec.source || `temp_focus_room:${room.room_id}`, timestamp: new Date().toISOString(), content_hash: sha256Sync(rawStr)
      }),
      human_logic: spec.human_logic || rawStr,
      ai_logic: spec.ai_logic || `AI Check (${spec.node_type || 'idea'}): ${synthesizeIdeaTitle(rawStr)}`,
      lean_check: { status: 'UNCHECKED', errors: [], symbols: [] },
      coords_2d: { x: 240 + idx * 48, y: 240, z: zLayer },
      coords_3d: { x: 240 + idx * 48, y: 240, z: zLayer },
      span_3d: [[240 + idx * 48, 420 + idx * 48], [240, 336], [zLayer, zLayer]],
      room_frames: { [room.room_id]: frameTranslation },
      room_memberships: [{ room_id: room.room_id, relevance_score: 1.0, role_in_room: 'focus_spawned', frame_translation: frameTranslation, layer_z: zLayer }],
      human_layer: { summary: spec.title || synthesizeIdeaTitle(rawStr), raw_notes: rawStr, spatial_pos: { x: 240 + idx * 48, y: 240, z: zLayer }, manual_override_lock: false },
      ai_layer: { room_cluster: room.goal_title, source_pointer: `temp_focus_room:${room.room_id}`, status: 'provisional', foreground_urgency: null, helper_notes: '', edges: [] }
    };
    overlapRooms.forEach(otherRid => {
      if (!otherRid || otherRid === room.room_id) return;
      const otherRoom = rooms.find(r => r.room_id === otherRid);
      const otherZ = otherRoom && typeof otherRoom.layer_index === 'number' ? otherRoom.layer_index : zLayer;
      const sharedFrame = `[${otherRoom ? otherRoom.goal_title : otherRid}] shared_intersection: ${synthesizeIdeaTitle(rawStr)}`;
      node.room_frames[otherRid] = sharedFrame;
      node.room_memberships.push({ room_id: otherRid, relevance_score: 0.7, role_in_room: 'shared_intersection', frame_translation: sharedFrame, layer_z: otherZ });
      if (!otherRoom) return;
      if (!otherRoom.contained_node_ids.includes(nid)) otherRoom.contained_node_ids.push(nid);
      if (!otherRoom.shared_node_ids.includes(nid)) otherRoom.shared_node_ids.push(nid);
      if (!room.shared_node_ids.includes(nid)) room.shared_node_ids.push(nid);
      const existingEdge = (gs.web_room_edges || []).find(e =>
        ((e.from_room_id === room.room_id && e.to_room_id === otherRid) || (e.from_room_id === otherRid && e.to_room_id === room.room_id)) &&
        e.flow_type === 'SHARED_IDEA_INTERSECTION'
      );
      if (existingEdge) {
        if (!existingEdge.shared_node_ids.includes(nid)) existingEdge.shared_node_ids.push(nid);
      } else {
        gs.web_room_edges.push({ from_room_id: room.room_id, to_room_id: otherRid, flow_type: 'SHARED_IDEA_INTERSECTION', shared_node_ids: [nid], relevance_weight: 0.7 });
      }
    });
    ensureV32NodeFields(node);
    synthesizeLeanDraftForNode(node, { lean_code: spec.lean_code || '' });
    if (isPlainIdeaNode(node)) stripPlainIdeaUrgency(node);
    nodes.push(node);
    if (!room.contained_node_ids.includes(nid)) room.contained_node_ids.push(nid);
    created.push(node);
  });
  return created;
}

function temp_focus_room_and_goal_resolution(room_id, action = {}, user_approval = false, graph_state = state) {
  const gs = graph_state || state;
  const rooms = Array.isArray(gs.goal_rooms) ? gs.goal_rooms : [];
  const room = rooms.find(r => r.room_id === room_id);
  if (!room) return { ok: false, error: `Goal Room not found: ${room_id}`, room: null };

  if (room.status !== 'APPROVED_COMMITTED') room.status = 'TEMP_FOCUS_ROOM';
  gs.active_focus_room_id = room.room_id;

  const nodes = Array.isArray(gs.nodes) ? gs.nodes : [];
  const newNodeSpecs = Array.isArray(action?.new_nodes) ? action.new_nodes : (action?.add_node ? [action.add_node] : []);
  const createdDuringFocus = _anchorFocusRoomNewNodes(room, newNodeSpecs, rooms, gs);

  const roomNodes = nodes.filter(n => (room.contained_node_ids || []).includes(n.id));
  const combinedHumanLogic = action?.human_logic ? String(action.human_logic) : roomNodes.map(n => n.human_logic || n.raw_immutable?.text || '').filter(Boolean).join(' | ');
  const combinedAiLogic = action?.ai_logic ? String(action.ai_logic) : roomNodes.map(n => n.ai_logic || n.tri_modal?.ai_logic || '').filter(Boolean).join(' | ');

  const roomSym = String(room.goal_title || room.room_id || 'goal_room').replace(/[^a-zA-Z0-9_]/g, '_').replace(/^([0-9])/, '_$1').replace(/_+/g, '_').replace(/^_+|_+$/g, '') || 'goal_room';
  const combinedLeanCode = action?.lean_code
    ? String(action.lean_code)
    : `structure ${roomSym}_GoalSpec where\n  human_intent : Prop\n  ai_invariant : human_intent → Prop\ntheorem ${roomSym}_goal_verified (g : ${roomSym}_GoalSpec) (h : g.human_intent) (inv : g.ai_invariant h) : g.ai_invariant h := by\n  exact inv`;

  const memberFailures = roomNodes.flatMap(n => (n.lean_check && n.lean_check.status === 'FAILED') ? n.lean_check.errors : []);
  const goalLeanCheck = runStrictLeanCheck(combinedLeanCode, null, {});
  const allErrors = Array.from(new Set([...(goalLeanCheck.errors || []), ...(action?.ignore_member_failures ? [] : memberFailures)]));
  const finalLeanProofCheck = {
    status: allErrors.length === 0 && goalLeanCheck.status === 'VERIFIED' ? 'VERIFIED' : 'FAILED',
    errors: allErrors,
    symbols: goalLeanCheck.symbols || []
  };

  room.resolution_artifact = {
    human_logic: combinedHumanLogic,
    ai_logic: combinedAiLogic,
    lean_proof_check: finalLeanProofCheck,
    approved_at: null
  };

  const blockedWithoutApproval = Boolean(action?.commit_goal_resolution && user_approval !== true);
  if (user_approval === true && finalLeanProofCheck.status === 'VERIFIED') {
    room.status = 'APPROVED_COMMITTED';
    room.resolution_artifact.approved_at = new Date().toISOString();
    roomNodes.forEach(n => {
      n.approved = true; n.resolved = true; n.lifecycle_state = 'VERIFIED_DONE';
      n.stage_state = 'COMMITTED_CODE'; n.sub_state = 'HEALTHY'; n.lean_locked = false;
      if (n.ai_layer) n.ai_layer.status = 'healthy';
      if (n.verify_emotion) n.verify_emotion.status = 'PASS';
      if (isPlainIdeaNode(n) && !(Array.isArray(n.logic_contract?.unbound_ifs) && n.logic_contract.unbound_ifs.length > 0)) stripPlainIdeaUrgency(n);
    });
    if (gs.active_focus_room_id === room.room_id) gs.active_focus_room_id = null;
  } else {
    room.status = action?.exit_focus ? 'PROVISIONAL_UNAPPROVED' : 'TEMP_FOCUS_ROOM';
    if (action?.exit_focus && gs.active_focus_room_id === room.room_id) gs.active_focus_room_id = null;
  }

  room.span_3d = computeSpan3D(roomNodes, [typeof room.layer_index === 'number' ? room.layer_index : 0, typeof room.layer_index === 'number' ? room.layer_index : 0]);
  computeGoalRoomUrgencyStats(room, nodes);
  return {
    ok: !blockedWithoutApproval,
    blocked_without_user_approval: blockedWithoutApproval,
    committed: room.status === 'APPROVED_COMMITTED',
    room,
    created_nodes: createdDuringFocus
  };
}

function syncProjectSpaceChartAndGoalRooms(projectId = state.active_project_id) {
  const pid = projectId || state.active_project_id || 'Auto_Pitcher';
  const projNodes = getProjectNodes(pid).filter(n => n && !n.is_ephemeral_focus && !n.archived && n.node_type !== 'raw_anchor');
  if (!Array.isArray(state.goal_rooms)) state.goal_rooms = [];
  if (!Array.isArray(state.web_room_edges)) state.web_room_edges = [];
  if (!projNodes.length) return { goal_rooms: [], web_room_edges: [] };

  const prevRoomById = new Map(state.goal_rooms.map(r => [r.room_id, r]));
  const codeItems = projNodes.filter(n => ['code_unit', 'code_ref', 'function', 'sheet_table'].includes(n.node_type || n.type)).map(n => ({ name: n.human_layer?.summary || n.title || n.id, path: n.ai_layer?.source_pointer || '', summary: n.ai_explanation || '' }));
  const trackerEntries = projNodes.filter(n => n.node_type === 'tracker_ref' || /\b(?:WO-|ISSUE-|JIRA-|TICKET-)/i.test(n.raw_immutable?.text || '')).map(n => ({ id: n.human_layer?.summary || n.id, title: n.title || '', summary: n.raw_immutable?.text || '' }));

  const attachments = { tracker_entries: trackerEntries, code_items: codeItems };
  const closeness = computePairwiseSpaceCloseness(projNodes, attachments);
  const { roomsList, newRoomEdges } = _clusterSpaceNodesAndRooms(projNodes, attachments, closeness, state);

  roomsList.forEach(rm => {
    rm.project_id = pid;
    const prev = prevRoomById.get(rm.room_id);
    if (prev) {
      if (prev.status === 'APPROVED_COMMITTED' || prev.status === 'TEMP_FOCUS_ROOM') rm.status = prev.status;
      if (prev.resolution_artifact && (prev.resolution_artifact.approved_at || prev.resolution_artifact.human_logic)) {
        rm.resolution_artifact = prev.resolution_artifact;
      }
    }
    computeGoalRoomUrgencyStats(rm, projNodes);
  });

  if (!state.active_focus_room_id || !roomsList.some(r => r.room_id === state.active_focus_room_id)) {
    const focusNode = typeof getActiveFocusNode === 'function' ? getActiveFocusNode() : null;
    const focusRoom = (focusNode && roomsList.find(r => r.contained_node_ids.includes(focusNode.id))) ||
      roomsList.slice().sort((a, b) => (b.room_urgency_stats?.max_urgency || 0) - (a.room_urgency_stats?.max_urgency || 0))[0];
    if (focusRoom) {
      state.active_focus_room_id = focusRoom.room_id;
      if (focusRoom.status === 'PROVISIONAL_UNAPPROVED') focusRoom.status = 'TEMP_FOCUS_ROOM';
    }
  }
  return { goal_rooms: roomsList, web_room_edges: newRoomEdges };
}

function getGoalRoomForNode(node, projectId = state.active_project_id) {
  if (!node) return null;
  const pid = node.project_id || projectId || state.active_project_id;
  const rooms = (state.goal_rooms || []).filter(r => !r.project_id || r.project_id === pid);
  if (!rooms.length) return null;
  const memIds = (Array.isArray(node.room_memberships) ? node.room_memberships : []).map(m => m.room_id);
  for (const rid of memIds) {
    const found = rooms.find(r => r.room_id === rid);
    if (found) return found;
  }
  const contained = rooms.find(r => Array.isArray(r.contained_node_ids) && r.contained_node_ids.includes(node.id));
  if (contained) return contained;
  const rc = String(node.ai_layer?.room_cluster || node.room_cluster || node.room || '').toLowerCase();
  if (rc) return rooms.find(r => String(r.goal_title || '').toLowerCase() === rc) || null;
  return null;
}

function formatNodeOrRoomUrgencyBadge(node) {
  if (!node) return { score: 1, label: 'Room-Scoped', text: '🫧 Room: 1/10', roomTitle: 'General' };
  const room = getGoalRoomForNode(node);
  const roomUrg = room ? Number(room.room_urgency_stats?.urgency_score ?? room.urgency_score ?? 2) : null;
  if (isPlainIdeaNode(node)) {
    const role = (node.room_memberships && node.room_memberships[0] && node.room_memberships[0].role_in_room) || node.node_type || 'idea';
    const leanSt = node.lean_check?.status || 'UNCHECKED';
    const effScore = roomUrg !== null ? roomUrg : (leanSt === 'FAILED' ? 8 : 2);
    const label = room ? `${room.goal_title} · ${role}` : `Room-Scoped · ${role}`;
    return { score: effScore, isPlainIdea: true, label, text: `🫧 ${effScore}/10 (${role})`, roomTitle: room ? room.goal_title : (node.room_cluster || 'General') };
  }
  const urg = computeLiveUrgency(node);
  const s = Number(urg.score ?? roomUrg ?? 2);
  return { score: s, isPlainIdea: false, label: urg.label || 'Active', text: `${urg.icon || '⚡'} ${s}/10`, roomTitle: room ? room.goal_title : (node.room_cluster || 'General') };
}

function getActiveFocusRoom(projectId = state.active_project_id) {
  const pid = projectId || state.active_project_id;
  const rooms = (state.goal_rooms || []).filter(r => !r.project_id || r.project_id === pid);
  if (!rooms.length) return null;
  const focusNode = typeof getActiveFocusNode === 'function' ? getActiveFocusNode() : null;
  if (focusNode) {
    const nodeRoom = getGoalRoomForNode(focusNode, pid);
    if (nodeRoom) return nodeRoom;
  }
  if (state.active_focus_room_id) {
    const found = rooms.find(r => r.room_id === state.active_focus_room_id);
    if (found) return found;
  }
  return rooms.find(r => r.status === 'TEMP_FOCUS_ROOM') || rooms[0] || null;
}

function getRecommendedNextTopic(projectId = state.active_project_id) {
  const pid = projectId || state.active_project_id;
  const projNodes = getProjectNodes(pid).filter(n => n && !n.archived && !n.is_ephemeral_focus);
  const rooms = (state.goal_rooms || []).filter(r => !r.project_id || r.project_id === pid);
  const skippedSet = new Set(Array.isArray(state.skipped_node_ids) ? state.skipped_node_ids : []);
  const rankedRooms = rooms.slice().sort((a, b) => Number(b.room_urgency_stats?.urgency_score ?? b.urgency_score ?? 2) - Number(a.room_urgency_stats?.urgency_score ?? a.urgency_score ?? 2));
  const topRoom = rankedRooms.find(r => r.status !== 'APPROVED_COMMITTED') || rankedRooms[0] || null;
  const candidateNodes = projNodes.filter(n => !skippedSet.has(n.id) && !n.resolved).sort((a, b) => {
    const failA = a.lean_check?.status === 'FAILED' || a.conflict_reason ? 1 : 0;
    const failB = b.lean_check?.status === 'FAILED' || b.conflict_reason ? 1 : 0;
    if (failA !== failB) return failB - failA;
    return formatNodeOrRoomUrgencyBadge(b).score - formatNodeOrRoomUrgencyBadge(a).score;
  });
  const topNode = candidateNodes[0] || projNodes[0] || null;
  if (!topNode && !topRoom) return null;
  const targetRoom = (topNode && getGoalRoomForNode(topNode, pid)) || topRoom;
  const roomUrg = targetRoom ? Number(targetRoom.room_urgency_stats?.urgency_score ?? targetRoom.urgency_score ?? 2) : 2;
  const title = topNode ? humanizeSymbolName(topNode.human_layer?.summary || topNode.id) : (targetRoom ? targetRoom.goal_title : 'Next Topic');
  let reason = 'Ready for quick review or brainstorm.';
  if (topNode && topNode.lean_check?.status === 'FAILED') reason = `Logic/Lean check failed: ${(topNode.lean_check.errors && topNode.lean_check.errors[0]) || 'Needs valid spec'}.`;
  else if (topNode && topNode.conflict_reason) reason = `Rule contradiction detected: ${topNode.conflict_reason}`;
  else if (topNode && topNode.question && !topNode.resolved) reason = `Open question: ${topNode.question}`;
  else if (targetRoom && targetRoom.status !== 'APPROVED_COMMITTED') reason = `Room "${targetRoom.goal_title}" is ${targetRoom.status} (⚡ ${roomUrg}/10) — review and confirm its goal.`;
  return { node: topNode, room: targetRoom, title, reason, roomUrg };
}

function renameTempFocusRoomCluster(roomId, newGoalTitle) {
  const clean = String(newGoalTitle || '').trim();
  if (!clean) return null;
  const room = (state.goal_rooms || []).find(r => r.room_id === roomId);
  if (!room) return null;
  room.goal_title = clean;
  (state.nodes || []).forEach(n => {
    if ((room.contained_node_ids || []).includes(n.id)) {
      if (n.ai_layer) n.ai_layer.room_cluster = clean;
      if (n.room_frames) n.room_frames[room.room_id] = `[${clean}] ${synthesizeIdeaTitle(n.raw_immutable?.text || n.human_layer?.summary || '')}`;
    }
  });
  if (typeof renderAll === 'function') renderAll();
  return room;
}

function translateSpan3DToGeometricExplanation(target) {
  if (!target || !Array.isArray(target.span_3d) || target.span_3d.length !== 3) return 'Bounded 2D region not yet computed.';
  const [[xi, xf], [yi, yf], [zi, zf]] = target.span_3d;
  return `Layer z=${zi}${zf !== zi ? `..${zf}` : ''} occupies 2D plane [${xi}..${xf}] × [${yi}..${yf}] (${Math.max(0, xf - xi)}×${Math.max(0, yf - yi)}px bounded region).`;
}

function reverseEngineerTopDownLeanProof(projectId = state.active_project_id) {
  const pid = projectId || state.active_project_id;
  const projNodes = getProjectNodes(pid);
  const rooms = (state.goal_rooms || []).filter(r => !r.project_id || r.project_id === pid);
  const summation = typeof computeSummationMajorGoal === 'function' ? computeSummationMajorGoal(pid) : { major_goal: pid };
  const roomProofs = rooms.map(rm => {
    const members = projNodes.filter(n => (rm.contained_node_ids || []).includes(n.id));
    const verifiedCount = members.filter(m => m.lean_check?.status === 'VERIFIED').length;
    return { room_id: rm.room_id, goal_title: rm.goal_title, layer_z: rm.layer_index ?? 0, geometric_bounds: translateSpan3DToGeometricExplanation(rm), verified_ratio: `${verifiedCount}/${members.length}`, all_paths_verified: members.length > 0 && verifiedCount === members.length };
  });
  return { major_goal: summation.major_goal || pid, rooms_checked: roomProofs.length, room_proofs: roomProofs };
}

function enterTempFocusRoom(roomId, opts = {}) {
  const room = (state.goal_rooms || []).find(r => r.room_id === roomId);
  if (!room) return null;
  if (opts && opts.inspectOnly) {
    if (typeof inspectRoomOrNode === 'function') {
      inspectRoomOrNode({ roomId });
    }
    return room;
  }
  temp_focus_room_and_goal_resolution(roomId, {}, false, state);
  state.zone_room_filter = room.goal_title || 'ALL';
  state.active_focus_room_id = room.room_id;
  const firstNode = getProjectNodes().find(n => (room.contained_node_ids || []).includes(n.id));
  if (firstNode) {
    state.active_focus = firstNode.id;
    state.activeFocusNodeId = firstNode.id;
    state.focusNodeId = firstNode.id;
    state.sticky_focus = { room_id: room.room_id, node_id: firstNode.id };
  } else {
    state.sticky_focus = { room_id: room.room_id, node_id: state.sticky_focus?.node_id || null };
  }
  state.room_screen_lens = 'focus';
  if (typeof scheduleRender === 'function') scheduleRender('enter_temp_focus_room');
  else if (typeof renderAll === 'function') renderAll();
  return room;
}

function approveAndCommitGoalRoom(roomId) {
  const res = temp_focus_room_and_goal_resolution(roomId, {}, true, state);
  if (typeof syncState === 'function') syncState();
  if (typeof renderAll === 'function') renderAll();
  return res;
}

function toggleWebFullSpace() {
  state.web_full_space_expanded = !state.web_full_space_expanded;
  state.web_show_all = state.web_full_space_expanded;
  const btn = document.getElementById('btn_web_scope');
  if (btn) {
    btn.textContent = state.web_full_space_expanded ? '🌌 Full Space (All Nodes)' : '🫧 Room Bubbles + Focus';
    btn.classList.toggle('active', !state.web_full_space_expanded);
  }
  if (typeof renderWebView === 'function') renderWebView();
}

function selectNextUrgentFocus(stateObj = state, opts = {}) {
  const s = stateObj || state;
  const projNodes = getProjectNodes(s.active_project_id).filter(n => n && !n.is_ephemeral_focus);
  if (!projNodes.length) return null;

  const activeTempId = s.temp_focus_id || s.zone_temp_focus_id || null;
  if (!opts.ignoreTempFocus && activeTempId) {
    const resolvedId = String(activeTempId).startsWith('temp-focus-')
      ? String(activeTempId).slice('temp-focus-'.length)
      : activeTempId;
    const tempNode = projNodes.find(n => n.id === resolvedId || n.id === activeTempId);
    if (tempNode && !tempNode.archived && !tempNode.resolved && tempNode.lifecycle_state !== 'VERIFIED_DONE') {
      ensureV32NodeFields(tempNode);
      if (typeof computeFocusLogicalScope === 'function') computeFocusLogicalScope(tempNode.id);
      if (typeof getOneHopNeighbors === 'function') getOneHopNeighbors(tempNode);
      s.active_focus = tempNode.id;
      s.activeFocusNodeId = tempNode.id;
      s.focusNodeId = tempNode.id;
      return tempNode;
    }
  }

  const skippedSet = new Set(Array.isArray(s.skipped_node_ids) ? s.skipped_node_ids : []);
  const { metrics } = computeGraphCyclesAndMetrics(projNodes);
  const baseEligible = projNodes.filter(n =>
    n &&
    !n.is_ephemeral_focus &&
    !n.archived &&
    n.node_type !== 'raw_anchor' &&
    !n.resolved &&
    n.lifecycle_state !== 'VERIFIED_DONE' &&
    n.stage_state !== 'COMMITTED_CODE'
  );
  let candidates = baseEligible.filter(n => !skippedSet.has(n.id));
  if (!candidates.length) {
    candidates = projNodes.filter(n => n && !n.is_ephemeral_focus && n.node_type !== 'raw_anchor' && !n.archived && !n.resolved && n.lifecycle_state !== 'VERIFIED_DONE' && !skippedSet.has(n.id));
  }
  if (!candidates.length && skippedSet.size > 0) {
    // Only fall back to skipped nodes when no unskipped urgent/blocker candidates remain
    candidates = baseEligible.length ? baseEligible.slice() : projNodes.filter(n => n && !n.is_ephemeral_focus && n.node_type !== 'raw_anchor' && !n.archived && !n.resolved && n.lifecycle_state !== 'VERIFIED_DONE');
  }
  if (!candidates.length) return null;

  const isBlockerOrDrift = (n, u) => {
    const hasDrift = Array.isArray(n.state_trace) && n.state_trace.some(t => t && t.drift);
    return (n.question_type === 'BLOCKER' || hasDrift || u.inCycle || n.lean_locked || n.sub_state === 'CO_THINKING_PAUSE' || Boolean(n.conflict_reason)) ? 1 : 0;
  };

  candidates.sort((a, b) => {
    const skipA = skippedSet.has(a.id) ? 1 : 0;
    const skipB = skippedSet.has(b.id) ? 1 : 0;
    if (skipA !== skipB) return skipA - skipB;
    const uA = computeLiveUrgency(a, metrics);
    const uB = computeLiveUrgency(b, metrics);
    if (uB.score !== uA.score) return uB.score - uA.score;
    const blkA = isBlockerOrDrift(a, uA);
    const blkB = isBlockerOrDrift(b, uB);
    if (blkB !== blkA) return blkB - blkA;
    if (uA.dependencyDepth !== uB.dependencyDepth) return uA.dependencyDepth - uB.dependencyDepth;
    if (uB.downstreamFanOut !== uA.downstreamFanOut) return uB.downstreamFanOut - uA.downstreamFanOut;
    return String(a.id).localeCompare(String(b.id));
  });

  const top = candidates[0];
  if (top) {
    s.active_focus = top.id;
    s.activeFocusNodeId = top.id;
    s.focusNodeId = top.id;
    s.zone_pinned_id = top.id;
    if (!opts.skipRender && typeof setActiveFocusNode === 'function') {
      setActiveFocusNode(top.id, { mode: 'urgency_first', reason: `Highest urgency (${computeLiveUrgency(top, metrics).score}/10)` });
    }
  }
  return top;
}

function skipUrgentNode(nodeId) {
  let targetId = nodeId || state.active_focus || state.activeFocusNodeId || state.zone_temp_focus_id;
  if (!targetId) return null;
  if (String(targetId).startsWith('temp-focus-')) {
    targetId = String(targetId).slice('temp-focus-'.length);
  }
  if (!Array.isArray(state.skipped_node_ids)) state.skipped_node_ids = [];
  if (!state.skipped_node_ids.includes(targetId)) {
    state.skipped_node_ids.push(targetId);
  }
  if (typeof exitFocus === 'function') {
    exitFocus({ keepActiveFocus: false, skipRender: true });
  } else if (state.temp_focus_id === targetId || state.zone_temp_focus_id === targetId || state.temp_focus_id === `temp-focus-${targetId}`) {
    state.temp_focus_id = null;
    state.zone_temp_focus_id = null;
    try { localStorage.removeItem('exocortex_zone_temp_focus_id'); } catch (_) {}
  }
  const next = selectNextUrgentFocus(state, { ignoreTempFocus: true });
  if (typeof syncState === 'function') syncState();
  if (typeof renderAll === 'function') renderAll();
  return next;
}

// V3.7 EPHEMERAL FOCUS LIFECYCLE, CHAT TOOLSET, CLARIFY/RESOLVE & SUMMATION GOAL
function _pruneEphemeralFocusNodes(projectId = null) {
  const ephIds = new Set();
  (state.nodes || []).forEach(n => {
    if (n && n.is_ephemeral_focus === true && (!projectId || n.project_id === projectId)) ephIds.add(n.id);
  });
  if (!ephIds.size) return [];
  state.nodes = (state.nodes || []).filter(n => !ephIds.has(n.id));
  (state.nodes || []).forEach(n => {
    if (!n) return;
    if (n.ai_layer && Array.isArray(n.ai_layer.edges)) n.ai_layer.edges = n.ai_layer.edges.filter(eid => !ephIds.has(eid));
    if (n.topology) {
      if (Array.isArray(n.topology.inputs_from)) n.topology.inputs_from = n.topology.inputs_from.filter(eid => !ephIds.has(eid));
      if (Array.isArray(n.topology.outputs_to)) n.topology.outputs_to = n.topology.outputs_to.filter(eid => !ephIds.has(eid));
    }
    if (n.connectors) {
      if (Array.isArray(n.connectors.uses)) n.connectors.uses = n.connectors.uses.filter(eid => !ephIds.has(eid));
      if (Array.isArray(n.connectors.used_by)) n.connectors.used_by = n.connectors.used_by.filter(eid => !ephIds.has(eid));
    }
    if (Array.isArray(n.contradicts_ids)) n.contradicts_ids = n.contradicts_ids.filter(eid => !ephIds.has(eid));
  });
  return Array.from(ephIds);
}

function enterFocus(targetId, opts = {}) {
  const rawId = targetId ? String(targetId) : '';
  const resolvedId = rawId.startsWith('temp-focus-') ? rawId.slice('temp-focus-'.length) : rawId;
  _pruneEphemeralFocusNodes();
  const projNodes = getProjectNodes(opts.projectId || state.active_project_id);
  const target = resolvedId ? projNodes.find(n => n.id === resolvedId && !n.is_ephemeral_focus) : null;
  if (!target) return null;
  ensureV32NodeFields(target);

  const oneHop = typeof getOneHopNeighbors === 'function' ? getOneHopNeighbors(target).filter(n => n && !n.is_ephemeral_focus) : [];
  const oneHopIds = oneHop.map(n => n.id);
  const tempId = `temp-focus-${target.id}`;
  const surfacedConflicts = [];
  const surfacedQuestions = [];
  if (target.conflict_reason) surfacedConflicts.push({ id: target.id, reason: target.conflict_reason });
  if (target.question) surfacedQuestions.push({ id: target.id, question: target.question });
  oneHop.forEach(nb => {
    if (nb.conflict_reason || (Array.isArray(nb.contradicts_ids) && nb.contradicts_ids.includes(target.id))) {
      surfacedConflicts.push({ id: nb.id, reason: nb.conflict_reason || `Contradicts ${target.human_layer?.summary || target.id}` });
    }
    if (nb.question) surfacedQuestions.push({ id: nb.id, question: nb.question });
  });
  const closenessScores = Object.assign({}, target.connectors?.closeness_scores || {}, { [target.id]: 1.0 });
  oneHopIds.forEach(nid => { if (closenessScores[nid] === undefined) closenessScores[nid] = 0.85; });

  const tempNode = {
    id: tempId, node_id: tempId, project_id: target.project_id,
    node_type: 'note', origin_source: 'ephemeral_focus',
    is_ephemeral_focus: true, is_temp_focus: true, ephemeral_target_id: target.id,
    type: target.type || 'task',
    room_cluster: target.room_cluster || target.ai_layer?.room_cluster || 'Focus Nodes',
    goal_ref: target.goal_ref || target.room_cluster || 'General',
    parent_goal_id: target.parent_goal_id || null,
    question: target.question || (surfacedQuestions[0]?.question || ''),
    surfaced_conflicts: surfacedConflicts, surfaced_questions: surfacedQuestions,
    connectors: {
      uses: Array.from(new Set([target.id, ...(target.connectors?.uses || []), ...oneHopIds])),
      used_by: Array.from(new Set([...(target.connectors?.used_by || [])])),
      closeness_scores: closenessScores
    },
    story_meaning: Object.assign({}, target.story_meaning || {}),
    human_layer: { summary: `Focus: ${target.human_layer?.summary || target.title || target.id}`, raw_notes: target.human_layer?.raw_notes || target.contents || '', spatial_pos: Object.assign({}, target.human_layer?.spatial_pos || { x: 260, y: 240, z: 0 }), manual_override_lock: false },
    ai_layer: { room_cluster: target.room_cluster || target.ai_layer?.room_cluster || 'Focus Nodes', source_pointer: `EphemeralFocus:${target.id}`, status: target.ai_layer?.status || 'healthy', foreground_urgency: target.ai_layer?.foreground_urgency || 2, helper_notes: `Ephemeral focus for ${target.id} (${oneHopIds.length} 1-hop links)`, edges: Array.from(new Set([target.id, ...oneHopIds])) }
  };
  ensureV32NodeFields(tempNode);
  state.nodes.push(tempNode);
  state.active_focus = target.id;
  state.activeFocusNodeId = target.id;
  state.focusNodeId = target.id;
  state.zone_pinned_id = target.id;
  state.temp_focus_id = tempNode.id;
  state.zone_temp_focus_id = tempNode.id;
  try {
    localStorage.setItem('exocortex_zone_pinned_id', target.id);
    localStorage.setItem('exocortex_zone_temp_focus_id', tempNode.id);
  } catch (_) {}
  if (!opts.skipRender && typeof renderAll === 'function') {
    if (typeof renderWhyHereBanner === 'function') renderWhyHereBanner();
    if (typeof renderPinnedZoneCard === 'function') renderPinnedZoneCard();
  }
  return { tempNode, targetNode: target, oneHopNeighbors: oneHop, surfacedConflicts, surfacedQuestions };
}

function exitFocus(opts = {}) {
  const removed = _pruneEphemeralFocusNodes(opts.projectId || null);
  state.temp_focus_id = null;
  state.zone_temp_focus_id = null;
  try { localStorage.removeItem('exocortex_zone_temp_focus_id'); } catch (_) {}
  if (!opts.keepActiveFocus) {
    state.active_focus = null;
    state.activeFocusNodeId = null;
    state.focusNodeId = null;
    state.zone_pinned_id = null;
    try { localStorage.removeItem('exocortex_zone_pinned_id'); } catch (_) {}
  }
  if (!opts.skipRender && typeof renderAll === 'function') renderAll();
  return { removedEphemeralIds: removed, active_focus: state.active_focus, temp_focus_id: state.temp_focus_id };
}
function leaveFocus(opts = {}) { return exitFocus(opts); }
function closeFocus(opts = {}) { return exitFocus(opts); }
function clearZoneTempFocus(opts = {}) { return exitFocus(opts); }

function computeSummationMajorGoal(projectId = state.active_project_id) {
  const pid = projectId || state.active_project_id || 'Auto_Pitcher';
  const nodes = getProjectNodes(pid).filter(n => n && !n.is_ephemeral_focus && !n.archived && n.node_type !== 'raw_anchor');
  const { metrics } = computeGraphCyclesAndMetrics(nodes);

  const subGoalMap = new Map();
  const roomMap = new Map();
  let resolvedCount = 0;
  let unresolvedBlockers = 0;
  let verifiedLogicCount = 0;
  const correctedItems = [];
  const pendingItems = [];

  nodes.forEach(n => {
    ensureV32NodeFields(n);
    const u = computeLiveUrgency(n, metrics);
    const isResolved = Boolean(n.resolved || n.lifecycle_state === 'VERIFIED_DONE' || n.stage_state === 'COMMITTED_CODE');
    const isBlocker = !isResolved && (u.score >= 7 || n.question_type === 'BLOCKER' || Boolean(n.conflict_reason) || n.lean_locked || n.sub_state === 'CO_THINKING_PAUSE');
    const hasVerifiedLogic = Boolean((n.tri_modal?.lean_status === 'verified' || n.verify_emotion?.status === 'PASS') && !n.lean_locked);

    if (isResolved) {
      resolvedCount++;
      correctedItems.push({ id: n.id, title: n.human_layer?.summary || n.id, goal_ref: n.goal_ref || n.room_cluster, room_cluster: n.room_cluster });
    } else {
      pendingItems.push({ id: n.id, title: n.human_layer?.summary || n.id, urgency: u.score, goal_ref: n.goal_ref || n.room_cluster, room_cluster: n.room_cluster, blocker: isBlocker });
    }
    if (isBlocker) unresolvedBlockers++;
    if (hasVerifiedLogic) verifiedLogicCount++;

    const gKey = String(n.parent_goal_id || n.goal_ref || n.room_cluster || 'General');
    if (!subGoalMap.has(gKey)) {
      subGoalMap.set(gKey, { key: gKey, goal_ref: n.goal_ref || gKey, parent_goal_id: n.parent_goal_id || null, resolved_count: 0, total_count: 0, unresolved_blockers: 0, node_ids: [] });
    }
    const sg = subGoalMap.get(gKey);
    sg.total_count++;
    sg.node_ids.push(n.id);
    if (isResolved) sg.resolved_count++;
    if (isBlocker) sg.unresolved_blockers++;

    const rKey = String(n.room_cluster || n.ai_layer?.room_cluster || 'Unclustered');
    if (!roomMap.has(rKey)) {
      roomMap.set(rKey, { room_cluster: rKey, resolved_count: 0, total_count: 0, unresolved_blockers: 0 });
    }
    const rm = roomMap.get(rKey);
    rm.total_count++;
    if (isResolved) rm.resolved_count++;
    if (isBlocker) rm.unresolved_blockers++;
  });

  const totalCount = nodes.length;
  const allUrgentCleared = totalCount > 0 && unresolvedBlockers === 0 && pendingItems.every(p => p.urgency <= 4);
  const subGoals = Array.from(subGoalMap.values());
  const roomSummations = Array.from(roomMap.values());
  const behaviorSummary = totalCount === 0
    ? 'No active nodes in project.'
    : `${resolvedCount}/${totalCount} resolved (${verifiedLogicCount} Lean-verified) · ${unresolvedBlockers} blocker(s) · ${roomSummations.length} room(s).`;

  const summation = {
    project_id: pid,
    resolved_count: resolvedCount,
    total_count: totalCount,
    unresolved_blockers: unresolvedBlockers,
    verified_logic_count: verifiedLogicCount,
    behavior_summary: behaviorSummary,
    sub_goals: subGoals,
    room_summations: roomSummations,
    corrected_items: correctedItems,
    pending_items: pendingItems,
    all_urgent_cleared: allUrgentCleared,
    updated_at: new Date().toISOString()
  };

  if (!state.project_summation_goals) state.project_summation_goals = {};
  state.project_summation_goals[pid] = summation;
  if (pid === state.active_project_id) state.summation_goal = summation;
  return summation;
}

function _resolveToolTargetNode(nodeId) {
  const raw = nodeId ? String(nodeId) : (state.active_focus || state.activeFocusNodeId || state.zone_temp_focus_id || '');
  const cleanId = raw.startsWith('temp-focus-') ? raw.slice('temp-focus-'.length) : raw;
  const projNodes = getProjectNodes(state.active_project_id);
  return projNodes.find(n => n.id === cleanId && !n.is_ephemeral_focus) || getActiveFocusNode();
}

const FOCUS_CHAT_TOOLSET = {
  getGraphStructure(scope = 'project') {
    const projNodes = getProjectNodes(state.active_project_id).filter(n => n && !n.is_ephemeral_focus && !n.archived);
    const focus = _resolveToolTargetNode();
    const pool = (scope === 'focus' && focus) ? [focus, ...(typeof getOneHopNeighbors === 'function' ? getOneHopNeighbors(focus) : [])] : projNodes;
    const rooms = {};
    pool.forEach(n => {
      const r = n.room_cluster || n.ai_layer?.room_cluster || 'Unclustered';
      if (!rooms[r]) rooms[r] = [];
      rooms[r].push({ id: n.id, title: n.human_layer?.summary || n.id, goal_ref: n.goal_ref, is_goal: Boolean(n.is_goal), edges: (n.ai_layer?.edges || []).slice() });
    });
    return { project_id: state.active_project_id, scope, node_count: pool.length, rooms };
  },
  getGoalHierarchy(goalId = null) {
    const nodes = getProjectNodes(state.active_project_id).filter(n => n && !n.is_ephemeral_focus && !n.archived);
    const goals = nodes.filter(n => n.is_goal && (!goalId || n.id === goalId));
    const hierarchy = goals.map(g => ({
      id: g.id, title: g.human_layer?.summary || g.id, goal_ref: g.goal_ref, parent_goal_id: g.parent_goal_id, kind: 'goal_node',
      children: nodes.filter(c => c.parent_goal_id === g.id || (c.id !== g.id && c.goal_ref === g.goal_ref)).map(c => ({ id: c.id, title: c.human_layer?.summary || c.id, resolved: Boolean(c.resolved) }))
    }));
    const goalRooms = (state.goal_rooms || []).filter(r => r && (!r.project_id || r.project_id === state.active_project_id));
    const qGoal = goalId ? String(goalId).toLowerCase() : '';
    goalRooms.forEach(r => {
      if (qGoal && String(r.room_id || '').toLowerCase() !== qGoal && String(r.goal_title || '').toLowerCase() !== qGoal) return;
      const containedSet = new Set(Array.isArray(r.contained_node_ids) ? r.contained_node_ids : []);
      const roomChildren = nodes
        .filter(c => containedSet.has(c.id) || (r.goal_title && (c.room_cluster === r.goal_title || c.ai_layer?.room_cluster === r.goal_title)))
        .map(c => ({ id: c.id, title: c.human_layer?.summary || c.id, resolved: Boolean(c.resolved) }));
      hierarchy.push({
        id: r.room_id,
        title: r.goal_title || r.room_id,
        goal_ref: r.goal_title || '',
        kind: 'goal_room',
        children: roomChildren
      });
    });
    return hierarchy;
  },
  findGoals(q = '', ref = '') {
    const ql = String(q || '').toLowerCase();
    const rl = String(ref || '').toLowerCase();
    const projNodes = getProjectNodes(state.active_project_id).filter(n => n && !n.is_ephemeral_focus && !n.archived);
    const goalNodes = projNodes
      .filter(n => n.is_goal || (rl && String(n.goal_ref || '').toLowerCase().includes(rl)))
      .filter(n => !ql || `${n.human_layer?.summary || ''} ${n.goal_ref || ''} ${n.human_layer?.raw_notes || ''}`.toLowerCase().includes(ql))
      .map(n => ({
        id: n.id,
        title: n.human_layer?.summary || n.id,
        summary: n.human_layer?.summary || n.id,
        room_cluster: n.room_cluster || n.ai_layer?.room_cluster || 'General',
        goal_ref: n.goal_ref || '',
        is_goal: true,
        kind: 'goal_node'
      }));

    const goalRooms = (state.goal_rooms || [])
      .filter(r => r && (!r.project_id || r.project_id === state.active_project_id))
      .filter(r => !rl || String(r.goal_title || '').toLowerCase().includes(rl))
      .filter(r => !ql || `${r.goal_title || ''} ${r.room_id || ''} ${r.goal_summary || ''}`.toLowerCase().includes(ql))
      .map(r => ({
        id: r.room_id,
        title: r.goal_title || r.room_id,
        goal_title: r.goal_title || r.room_id,
        room_cluster: r.goal_title || r.room_id,
        node_count: Array.isArray(r.contained_node_ids) ? r.contained_node_ids.length : 0,
        kind: 'goal_room'
      }));

    const combined = [...goalNodes, ...goalRooms];
    if (combined.length > 0) return combined;

    const clusterCounts = new Map();
    projNodes.forEach(n => {
      const roomName = String(n.room_cluster || n.ai_layer?.room_cluster || '').trim();
      if (!roomName) return;
      clusterCounts.set(roomName, (clusterCounts.get(roomName) || 0) + 1);
    });
    const clusters = [];
    clusterCounts.forEach((node_count, roomName) => {
      if (!ql || roomName.toLowerCase().includes(ql)) {
        clusters.push({
          id: `room:${roomName}`,
          title: roomName,
          room_cluster: roomName,
          node_count,
          kind: 'room_cluster'
        });
      }
    });
    return clusters;
  },
  relateToGoal(nodeId, goalId, reason = '') {
    const node = _resolveToolTargetNode(nodeId);
    if (!node) return null;
    ensureV32NodeFields(node);
    const pid = node.project_id || state.active_project_id;
    const rawGoalId = String(goalId || '').trim();
    const goalKey = rawGoalId.toLowerCase();
    const projNodes = getProjectNodes(pid);
    const goalNode = projNodes.find(n => n.id === rawGoalId);
    const goalRoom = (state.goal_rooms || []).find(r =>
      r && (!r.project_id || r.project_id === pid) &&
      (r.room_id === rawGoalId || String(r.goal_title || '').trim().toLowerCase() === goalKey)
    );
    const syntheticCluster = rawGoalId.startsWith('room:') ? rawGoalId.slice(5).trim() : '';
    const matchingClusterNode = !goalNode && !goalRoom
      ? projNodes.find(n => {
          const rc = String(n.room_cluster || n.ai_layer?.room_cluster || '').trim();
          return rc && (rc.toLowerCase() === goalKey || (syntheticCluster && rc.toLowerCase() === syntheticCluster.toLowerCase()));
        })
      : null;
    const clusterName = syntheticCluster || (matchingClusterNode ? String(matchingClusterNode.room_cluster || matchingClusterNode.ai_layer?.room_cluster || '').trim() : '');

    if (goalNode) {
      node.parent_goal_id = goalNode.id;
      node.goal_ref = goalNode.goal_ref || goalNode.human_layer?.summary || node.goal_ref;
      if (goalNode.room_cluster) {
        node.room_cluster = goalNode.room_cluster;
        node.room = goalNode.room_cluster;
        if (node.ai_layer) node.ai_layer.room_cluster = goalNode.room_cluster;
      }
    } else if (goalRoom || clusterName) {
      const targetTitle = (goalRoom && goalRoom.goal_title) || clusterName || rawGoalId;
      node.parent_goal_id = goalRoom ? goalRoom.room_id : rawGoalId;
      node.goal_ref = targetTitle;
      node.room_cluster = targetTitle;
      node.room = targetTitle;
      if (node.ai_layer) node.ai_layer.room_cluster = targetTitle;
      if (goalRoom) {
        if (!Array.isArray(goalRoom.contained_node_ids)) goalRoom.contained_node_ids = [];
        if (!goalRoom.contained_node_ids.includes(node.id)) goalRoom.contained_node_ids.push(node.id);
        if (!Array.isArray(node.room_memberships)) node.room_memberships = [];
        if (!node.room_memberships.some(m => m && m.room_id === goalRoom.room_id)) {
          node.room_memberships.push({ room_id: goalRoom.room_id, room_title: targetTitle });
        }
      }
    } else {
      node.parent_goal_id = rawGoalId;
    }

    if (reason) node.human_notes = node.human_notes ? `${node.human_notes}\n[Goal Link]: ${reason}` : `[Goal Link]: ${reason}`;
    computeSummationMajorGoal(node.project_id);
    return { nodeId: node.id, parent_goal_id: node.parent_goal_id, goal_ref: node.goal_ref, room_cluster: node.room_cluster };
  },
  searchGraphNodes(q = '', filters = {}) {
    const ql = String(q || '').toLowerCase();
    return getProjectNodes(state.active_project_id).filter(n => {
      if (!n || n.is_ephemeral_focus || n.archived) return false;
      if (filters.room_cluster && n.room_cluster !== filters.room_cluster) return false;
      if (filters.goal_ref && n.goal_ref !== filters.goal_ref) return false;
      if (filters.resolved !== undefined && Boolean(n.resolved) !== Boolean(filters.resolved)) return false;
      return !ql || `${n.human_layer?.summary || ''} ${n.human_layer?.raw_notes || ''} ${n.ai_explanation || ''}`.toLowerCase().includes(ql);
    });
  },
  findRelatedOrConflictingNodes(nodeId) {
    const node = _resolveToolTargetNode(nodeId);
    if (!node) return { related: [], conflicting: [] };
    const oneHop = typeof getOneHopNeighbors === 'function' ? getOneHopNeighbors(node).filter(n => !n.is_ephemeral_focus) : [];
    const projNodes = getProjectNodes(node.project_id).filter(n => n && n.id !== node.id && !n.is_ephemeral_focus);
    const conflicting = projNodes.filter(n => (node.contradicts_ids || []).includes(n.id) || (n.contradicts_ids || []).includes(node.id) || Boolean(n.conflict_reason));
    return { related: oneHop, conflicting };
  },
  getUrgentQueue(limit = 10, includeSkipped = false) {
    const skipped = new Set(Array.isArray(state.skipped_node_ids) ? state.skipped_node_ids : []);
    const projNodes = getProjectNodes(state.active_project_id).filter(n => n && !n.is_ephemeral_focus && !n.archived && n.node_type !== 'raw_anchor' && !n.resolved);
    const { metrics } = computeGraphCyclesAndMetrics(projNodes);
    const list = projNodes.filter(n => includeSkipped || !skipped.has(n.id))
      .map(n => ({ node: n, urgency: computeLiveUrgency(n, metrics) }))
      .sort((a, b) => b.urgency.score - a.urgency.score);
    return list.slice(0, Math.max(1, limit)).map(x => ({ id: x.node.id, title: x.node.human_layer?.summary, score: x.urgency.score, skipped: skipped.has(x.node.id) }));
  },
  getNeighborhoodContext(nodeId, depth = 1) {
    const node = _resolveToolTargetNode(nodeId);
    if (!node) return null;
    const oneHop = typeof getOneHopNeighbors === 'function' ? getOneHopNeighbors(node).filter(n => !n.is_ephemeral_focus) : [];
    return { target: node, depth, neighbors: oneHop };
  },
  ingestTopicFromChat(text, opts = {}) {
    return ingestIdea(text, opts);
  },
  updateFocusNode(nodeId, patch = {}) {
    const node = _resolveToolTargetNode(nodeId);
    if (!node || !patch || typeof patch !== 'object') return null;
    ensureV32NodeFields(node);
    if (patch.summary !== undefined) { node.human_layer.summary = String(patch.summary); node.title = String(patch.summary); }
    if (patch.human_notes !== undefined) node.human_notes = String(patch.human_notes);
    if (patch.ai_explanation !== undefined) node.ai_explanation = String(patch.ai_explanation);
    if (patch.room_cluster !== undefined) {
      node.room_cluster = String(patch.room_cluster);
      node.room = node.room_cluster;
      if (node.ai_layer) node.ai_layer.room_cluster = node.room_cluster;
    }
    if (patch.goal_ref !== undefined) node.goal_ref = String(patch.goal_ref);
    if (patch.parent_goal_id !== undefined) node.parent_goal_id = patch.parent_goal_id;
    if (patch.question !== undefined) { node.question = String(patch.question); node.active_question = String(patch.question); }
    computeLiveUrgency(node);
    computeSummationMajorGoal(node.project_id);
    return node;
  },
  updateNodeLogicAndLean(nodeId, logicPatch = '', leanPatch = null) {
    const node = _resolveToolTargetNode(nodeId);
    if (!node) return null;
    ensureV32NodeFields(node);
    if (logicPatch) {
      node.tri_modal.ai_logic = String(logicPatch);
      node.ai_explanation = String(logicPatch);
      if (node.cognitive) node.cognitive.ai_understanding = String(logicPatch);
    }
    if (leanPatch !== null && leanPatch !== undefined) {
      node.tri_modal.lean_code = String(leanPatch);
      node.lean_code = String(leanPatch);
      node.tri_modal.lean_status = 'draft';
      node.lean_locked = false;
    } else if (typeof synthesizeLeanDraftForNode === 'function') {
      synthesizeLeanDraftForNode(node);
    }
    if (typeof recomputeDynamicRisks === 'function') recomputeDynamicRisks(node);
    computeLiveUrgency(node);
    computeSummationMajorGoal(node.project_id);
    return node;
  },
  createConnectedNode(spec = {}) {
    const parent = _resolveToolTargetNode(spec.parentId || spec.fromId);
    const nid = spec.id || `chat-node-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`;
    const rawText = String(spec.raw_notes || spec.text || spec.summary || nid);
    const created = {
      id: nid, node_id: nid, project_id: spec.project_id || (parent ? parent.project_id : state.active_project_id),
      node_type: spec.node_type || 'task', type: spec.type || 'task',
      room_cluster: spec.room_cluster || (parent ? parent.room_cluster : 'Story Rules'),
      goal_ref: spec.goal_ref || (parent ? parent.goal_ref : 'General'),
      parent_goal_id: spec.parent_goal_id !== undefined ? spec.parent_goal_id : (parent ? parent.parent_goal_id : null),
      is_goal: Boolean(spec.is_goal),
      raw_immutable: Object.freeze({ raw_text: rawText, source_artifact: 'chat_tool', content_hash: sha256Sync(rawText) }),
      human_layer: { summary: spec.summary || synthesizeIdeaTitle(rawText), raw_notes: rawText, spatial_pos: { x: 280, y: 280, z: 0 }, manual_override_lock: false },
      ai_layer: { room_cluster: spec.room_cluster || (parent ? parent.room_cluster : 'Story Rules'), source_pointer: 'ChatTool:createConnectedNode', status: 'healthy', foreground_urgency: 2, helper_notes: rawText, edges: parent ? [parent.id] : [] }
    };
    ensureV32NodeFields(created);
    state.nodes.push(created);
    if (parent && !parent.ai_layer.edges.includes(created.id)) {
      parent.ai_layer.edges.push(created.id);
      parent.connectors.uses.push(created.id);
      created.connectors.used_by.push(parent.id);
    }
    computeLiveUrgency(created);
    computeSummationMajorGoal(created.project_id);
    return created;
  },
  linkNodes(fromId, toId, relType = 'uses') {
    const a = _resolveToolTargetNode(fromId);
    const b = _resolveToolTargetNode(toId);
    if (!a || !b || a.id === b.id) return null;
    ensureV32NodeFields(a);
    ensureV32NodeFields(b);
    if (!a.ai_layer.edges.includes(b.id)) a.ai_layer.edges.push(b.id);
    if (!b.ai_layer.edges.includes(a.id)) b.ai_layer.edges.push(a.id);
    if (!a.connectors.uses.includes(b.id)) a.connectors.uses.push(b.id);
    if (!b.connectors.used_by.includes(a.id)) b.connectors.used_by.push(a.id);
    if (relType === 'contradicts' && !a.contradicts_ids.includes(b.id)) a.contradicts_ids.push(b.id);
    return { from: a.id, to: b.id, relType };
  },
  flagNeighborImpact(nbrId, reason = '') {
    const nbr = getProjectNodes(state.active_project_id).find(n => n.id === nbrId && !n.is_ephemeral_focus);
    if (!nbr) return null;
    const item = { id: `flag-${nbr.id}-${Date.now().toString(36)}`, type: 'neighbor_impact', targetNodeId: nbr.id, neighbor_id: nbr.id, reason: String(reason || 'Impacted by active focus clarification'), status: 'pending', ts: new Date().toISOString() };
    if (!Array.isArray(state.pendingProposals)) state.pendingProposals = [];
    state.pendingProposals.push(item);
    return item;
  },
  proposeFocusShift(targetId, reason = '') {
    const target = _resolveToolTargetNode(targetId);
    if (!target) return null;
    if (typeof proposeNodeAction === 'function') {
      proposeNodeAction({ type: 'focus_shift', targetNodeId: target.id, proposedValue: '', reason: String(reason || '') });
    }
    return { targetNodeId: target.id, reason };
  },
  setInteractionStyle(styleOrPrefs, opts = {}) {
    return typeof setInteractionStyle === 'function' ? setInteractionStyle(styleOrPrefs, opts) : null;
  },
  getInteractionMemory(opts = {}) {
    return typeof getInteractionMemory === 'function' ? getInteractionMemory(opts) : null;
  }
};

function buildFocusChatToolsetPromptSpec(focusNodeId = '') {
  const targetHint = focusNodeId ? ` (defaults to active focus node "${focusNodeId}" when omitted or "active")` : ' (defaults to active focus node when omitted or "active")';
  return [
    `Available FOCUS_CHAT_TOOLSET functions (optional "tool_calls" array in JSON response):`,
    `- getGraphStructure({ scope: "project" | "focus" }) -> rooms, node counts, and edges.`,
    `- getGoalHierarchy({ goalId: null | string }) -> goals and linked child nodes.`,
    `- findGoals({ q: string, ref: string }) -> matching goal nodes.`,
    `- relateToGoal({ nodeId?: string, goalId: string, reason?: string }) -> link node to goal & align room${targetHint}.`,
    `- searchGraphNodes({ q: string, filters?: { room_cluster?, goal_ref?, resolved? } }) -> search project nodes.`,
    `- findRelatedOrConflictingNodes({ nodeId?: string }) -> 1-hop related & contradicting nodes${targetHint}.`,
    `- getUrgentQueue({ limit?: number, includeSkipped?: boolean }) -> ranked urgent nodes.`,
    `- getNeighborhoodContext({ nodeId?: string, depth?: number }) -> target node + 1-hop neighbors${targetHint}.`,
    `- ingestTopicFromChat({ text: string, opts?: object }) -> ingest & split new topic into graph nodes.`,
    `- updateFocusNode({ nodeId?: string, patch: { summary?, human_notes?, ai_explanation?, room_cluster?, goal_ref?, parent_goal_id?, question? } }) -> edit target node (never mutates raw_immutable)${targetHint}.`,
    `- updateNodeLogicAndLean({ nodeId?: string, logicPatch?: string, leanPatch?: string | null }) -> update tri_modal AI logic & Lean code${targetHint}.`,
    `- createConnectedNode({ spec: { parentId?, summary, raw_notes?, type?, room_cluster?, goal_ref?, is_goal? } }) -> create & link new node${targetHint}.`,
    `- linkNodes({ fromId?: string, toId: string, relType?: "uses" | "contradicts" }) -> create edge between nodes${targetHint}.`,
    `- flagNeighborImpact({ nbrId: string, reason?: string }) -> stage pending impact flag on neighbor.`,
    `- proposeFocusShift({ targetId: string, reason?: string }) -> propose shifting focus to another node.`,
    `- setInteractionStyle({ styleOrPrefs: string | object, opts?: object }) -> update §14 interaction memory.`,
    `- getInteractionMemory({ opts?: object }) -> read §14 interaction memory.`,
    `Call format: "tool_calls": [{"tool": "<fnName>", "args": { ... }}]`
  ].join('\n');
}

function _extractFocusToolCalls(rawResponseOrCalls) {
  if (!rawResponseOrCalls) return [];
  if (Array.isArray(rawResponseOrCalls)) return rawResponseOrCalls;
  if (typeof rawResponseOrCalls === 'string') {
    const trimmed = rawResponseOrCalls.trim();
    if (!trimmed) return [];
    try {
      const parsed = JSON.parse(trimmed);
      return _extractFocusToolCalls(parsed);
    } catch (_) {
      const blockMatch = trimmed.match(/"tool_calls"\s*:\s*(\[[\s\S]*?\])/);
      if (blockMatch) {
        try {
          const arr = JSON.parse(blockMatch[1]);
          return Array.isArray(arr) ? arr : [];
        } catch (err) {
          return [{ __malformed: true, raw: blockMatch[1], error: err.message }];
        }
      }
      return [];
    }
  }
  if (typeof rawResponseOrCalls === 'object') {
    const candidate = rawResponseOrCalls.tool_calls || rawResponseOrCalls.toolCalls || rawResponseOrCalls.focus_tool_calls;
    if (Array.isArray(candidate)) return candidate;
    if (candidate !== undefined && candidate !== null) {
      return [{ __malformed: true, raw: candidate, error: 'tool_calls must be an array' }];
    }
    if (typeof rawResponseOrCalls.tool === 'string' || typeof rawResponseOrCalls.name === 'string' || typeof rawResponseOrCalls.fn === 'string') {
      return [rawResponseOrCalls];
    }
    if (typeof rawResponseOrCalls.reply === 'string' && rawResponseOrCalls.reply.includes('tool_calls')) {
      return _extractFocusToolCalls(rawResponseOrCalls.reply);
    }
  }
  return [];
}

function _normalizeFocusToolCallArgs(toolName, rawArgs, defaultNodeId) {
  const isPlainObj = v => Boolean(v && typeof v === 'object' && !Array.isArray(v));
  const resolveNodeArg = v => {
    const s = v === undefined || v === null ? '' : String(v).trim();
    if (!s || s === 'active' || s === 'current' || s === 'focus' || s === 'self') return defaultNodeId;
    return s;
  };
  const sanitizePatch = patch => {
    if (!isPlainObj(patch)) return {};
    const copy = { ...patch };
    delete copy.raw_immutable;
    return copy;
  };

  let fnArgs = [];
  let targetNodeIdForCall = defaultNodeId;
  if (Array.isArray(rawArgs)) {
    switch (toolName) {
      case 'relateToGoal':
        targetNodeIdForCall = resolveNodeArg(rawArgs[0]);
        fnArgs = [targetNodeIdForCall, rawArgs[1], rawArgs[2] || ''];
        break;
      case 'findRelatedOrConflictingNodes':
        targetNodeIdForCall = resolveNodeArg(rawArgs[0]);
        fnArgs = [targetNodeIdForCall];
        break;
      case 'getNeighborhoodContext':
        targetNodeIdForCall = resolveNodeArg(rawArgs[0]);
        fnArgs = [targetNodeIdForCall, rawArgs[1] !== undefined ? rawArgs[1] : 1];
        break;
      case 'updateFocusNode':
        if (rawArgs.length === 1 && isPlainObj(rawArgs[0])) {
          targetNodeIdForCall = resolveNodeArg(rawArgs[0].nodeId);
          fnArgs = [targetNodeIdForCall, sanitizePatch(rawArgs[0].patch || rawArgs[0])];
        } else {
          targetNodeIdForCall = resolveNodeArg(rawArgs[0]);
          fnArgs = [targetNodeIdForCall, sanitizePatch(rawArgs[1] || {})];
        }
        break;
      case 'updateNodeLogicAndLean':
        targetNodeIdForCall = resolveNodeArg(rawArgs[0]);
        fnArgs = [targetNodeIdForCall, rawArgs[1] || '', rawArgs[2] !== undefined ? rawArgs[2] : null];
        break;
      case 'createConnectedNode': {
        const spec = isPlainObj(rawArgs[0]) ? { ...rawArgs[0] } : {};
        if (!spec.parentId && !spec.fromId && defaultNodeId) spec.parentId = defaultNodeId;
        targetNodeIdForCall = spec.parentId || spec.fromId || defaultNodeId;
        fnArgs = [spec];
        break;
      }
      case 'linkNodes':
        if (rawArgs.length === 1) {
          targetNodeIdForCall = defaultNodeId;
          fnArgs = [defaultNodeId, rawArgs[0], 'uses'];
        } else {
          targetNodeIdForCall = resolveNodeArg(rawArgs[0]);
          fnArgs = [targetNodeIdForCall, rawArgs[1], rawArgs[2] || 'uses'];
        }
        break;
      default:
        fnArgs = rawArgs;
    }
    return { fnArgs, targetNodeIdForCall };
  }

  const a = isPlainObj(rawArgs) ? rawArgs : {};
  switch (toolName) {
    case 'getGraphStructure':
      fnArgs = [a.scope || 'project'];
      break;
    case 'getGoalHierarchy':
      fnArgs = [a.goalId !== undefined ? a.goalId : null];
      break;
    case 'findGoals':
      fnArgs = [a.q !== undefined ? a.q : (a.query || ''), a.ref !== undefined ? a.ref : (a.goal_ref || '')];
      break;
    case 'relateToGoal':
      targetNodeIdForCall = resolveNodeArg(a.nodeId || a.id);
      fnArgs = [targetNodeIdForCall, a.goalId || a.goal_id || '', a.reason || ''];
      break;
    case 'searchGraphNodes':
      fnArgs = [a.q !== undefined ? a.q : (a.query || ''), isPlainObj(a.filters) ? a.filters : {}];
      break;
    case 'findRelatedOrConflictingNodes':
      targetNodeIdForCall = resolveNodeArg(a.nodeId || a.id);
      fnArgs = [targetNodeIdForCall];
      break;
    case 'getUrgentQueue':
      fnArgs = [a.limit !== undefined ? a.limit : 10, Boolean(a.includeSkipped)];
      break;
    case 'getNeighborhoodContext':
      targetNodeIdForCall = resolveNodeArg(a.nodeId || a.id);
      fnArgs = [targetNodeIdForCall, a.depth !== undefined ? a.depth : 1];
      break;
    case 'ingestTopicFromChat':
      fnArgs = [a.text || a.topic || '', isPlainObj(a.opts) ? a.opts : {}];
      break;
    case 'updateFocusNode': {
      targetNodeIdForCall = resolveNodeArg(a.nodeId || a.id);
      const patchSource = isPlainObj(a.patch) ? a.patch : (() => {
        const rest = { ...a };
        delete rest.nodeId;
        delete rest.id;
        return rest;
      })();
      fnArgs = [targetNodeIdForCall, sanitizePatch(patchSource)];
      break;
    }
    case 'updateNodeLogicAndLean':
      targetNodeIdForCall = resolveNodeArg(a.nodeId || a.id);
      fnArgs = [
        targetNodeIdForCall,
        a.logicPatch !== undefined ? a.logicPatch : (a.logic !== undefined ? a.logic : (a.ai_logic || '')),
        a.leanPatch !== undefined ? a.leanPatch : (a.lean !== undefined ? a.lean : (a.lean_code !== undefined ? a.lean_code : null))
      ];
      break;
    case 'createConnectedNode': {
      const spec = isPlainObj(a.spec) ? { ...a.spec } : { ...a };
      if (!spec.parentId && !spec.fromId && defaultNodeId) spec.parentId = defaultNodeId;
      targetNodeIdForCall = spec.parentId || spec.fromId || defaultNodeId;
      fnArgs = [spec];
      break;
    }
    case 'linkNodes':
      targetNodeIdForCall = resolveNodeArg(a.fromId || a.from || a.nodeId);
      fnArgs = [targetNodeIdForCall, a.toId || a.to || a.targetId || '', a.relType || a.rel || 'uses'];
      break;
    case 'flagNeighborImpact':
      targetNodeIdForCall = resolveNodeArg(a.nbrId || a.neighborId || a.id);
      fnArgs = [targetNodeIdForCall, a.reason || ''];
      break;
    case 'proposeFocusShift':
      targetNodeIdForCall = resolveNodeArg(a.targetId || a.target_node_id || a.nodeId);
      fnArgs = [targetNodeIdForCall, a.reason || ''];
      break;
    case 'setInteractionStyle':
      fnArgs = [a.styleOrPrefs !== undefined ? a.styleOrPrefs : (a.style !== undefined ? a.style : (a.prefs || a)), isPlainObj(a.opts) ? a.opts : {}];
      break;
    case 'getInteractionMemory':
      fnArgs = [isPlainObj(a.opts) ? a.opts : {}];
      break;
    default:
      fnArgs = [a];
  }
  return { fnArgs, targetNodeIdForCall };
}

function _executeSingleFocusToolCall(rawCall, index, defaultNodeId, frozenRawSnapshots) {
  const ts = new Date().toISOString();
  const isPlainObj = v => Boolean(v && typeof v === 'object' && !Array.isArray(v));
  const mutatingTools = new Set([
    'relateToGoal', 'ingestTopicFromChat', 'updateFocusNode', 'updateNodeLogicAndLean',
    'createConnectedNode', 'linkNodes', 'flagNeighborImpact', 'proposeFocusShift'
  ]);

  if (!isPlainObj(rawCall) || rawCall.__malformed) {
    return {
      index,
      tool: (rawCall && (rawCall.tool || rawCall.name || rawCall.fn)) || '',
      args: rawCall && rawCall.raw !== undefined ? rawCall.raw : rawCall,
      ok: false,
      status: 'malformed_tool_call',
      mutated: false,
      error: (rawCall && rawCall.error) || 'Malformed tool call entry',
      ts
    };
  }

  const toolName = String(rawCall.tool || rawCall.name || rawCall.fn || rawCall.function || '').trim();
  if (!toolName) {
    return {
      index,
      tool: '',
      args: rawCall.args ?? rawCall.arguments ?? rawCall.params ?? null,
      ok: false,
      status: 'malformed_tool_call',
      mutated: false,
      error: 'Missing tool name',
      ts
    };
  }

  if (!Object.prototype.hasOwnProperty.call(FOCUS_CHAT_TOOLSET, toolName) || typeof FOCUS_CHAT_TOOLSET[toolName] !== 'function') {
    return {
      index,
      tool: toolName,
      args: rawCall.args ?? rawCall.arguments ?? rawCall.params ?? null,
      ok: false,
      status: 'skipped_unknown_tool',
      mutated: false,
      error: `Unknown FOCUS_CHAT_TOOLSET function: ${toolName}`,
      ts
    };
  }

  let rawArgs = rawCall.args !== undefined ? rawCall.args : (rawCall.arguments !== undefined ? rawCall.arguments : rawCall.params);
  if (typeof rawArgs === 'string') {
    try {
      rawArgs = rawArgs.trim() ? JSON.parse(rawArgs) : {};
    } catch (err) {
      return {
        index,
        tool: toolName,
        args: rawArgs,
        ok: false,
        status: 'malformed_tool_call',
        mutated: false,
        error: `Invalid JSON args: ${err.message}`,
        ts
      };
    }
  }

  const { fnArgs, targetNodeIdForCall } = _normalizeFocusToolCallArgs(toolName, rawArgs, defaultNodeId);

  try {
    const result = FOCUS_CHAT_TOOLSET[toolName](...fnArgs);
    (state.nodes || []).forEach(n => {
      if (!n || !n.id) return;
      const origFrozen = frozenRawSnapshots.get(n.id);
      if (origFrozen && n.raw_immutable !== origFrozen) {
        n.raw_immutable = origFrozen;
      } else if (n.raw_immutable && !Object.isFrozen(n.raw_immutable)) {
        n.raw_immutable = Object.freeze(n.raw_immutable);
      }
    });

    const isMutated = mutatingTools.has(toolName) && result !== null && result !== undefined;
    if (isMutated) {
      const affectedNode = _resolveToolTargetNode(targetNodeIdForCall || defaultNodeId);
      if (affectedNode && typeof computeLiveUrgency === 'function') computeLiveUrgency(affectedNode);
      if (typeof computeSummationMajorGoal === 'function') {
        computeSummationMajorGoal((affectedNode && affectedNode.project_id) || state.active_project_id);
      }
    }

    const compactResult = (result && typeof result === 'object' && result.id && result.human_layer)
      ? { id: result.id, summary: result.human_layer.summary, room_cluster: result.room_cluster, goal_ref: result.goal_ref, urgency: result.urgency || result.aiUrgencyScore }
      : result;

    return {
      index,
      tool: toolName,
      args: fnArgs,
      targetNodeId: targetNodeIdForCall || null,
      ok: result !== null && result !== undefined,
      status: (result !== null && result !== undefined) ? 'executed' : 'noop',
      mutated: isMutated,
      result: compactResult,
      ts
    };
  } catch (err) {
    return {
      index,
      tool: toolName,
      args: fnArgs,
      targetNodeId: targetNodeIdForCall || null,
      ok: false,
      status: 'error',
      mutated: false,
      error: err && err.message ? err.message : String(err),
      ts
    };
  }
}

function executeParsedFocusToolCalls(rawResponseOrCalls, opts = {}) {
  const calls = _extractFocusToolCalls(rawResponseOrCalls);
  const explicitTarget = opts.focusNode && !opts.focusNode.is_ephemeral_focus ? opts.focusNode : null;
  const defaultTarget = _resolveToolTargetNode(opts.focusNodeId || (explicitTarget && explicitTarget.id) || '') || explicitTarget;
  const defaultNodeId = defaultTarget ? defaultTarget.id : (opts.focusNodeId || '');

  const frozenRawSnapshots = new Map();
  (state.nodes || []).forEach(n => {
    if (n && n.id && n.raw_immutable) frozenRawSnapshots.set(n.id, n.raw_immutable);
  });

  const executedToolCalls = [];
  let anyMutated = false;
  for (let i = 0; i < calls.length; i++) {
    const entry = _executeSingleFocusToolCall(calls[i], i, defaultNodeId, frozenRawSnapshots);
    if (entry.mutated) anyMutated = true;
    executedToolCalls.push(entry);
  }

  if (opts.chatTurn && typeof opts.chatTurn === 'object') {
    opts.chatTurn.executed_tool_calls = executedToolCalls;
  }
  if (defaultTarget) {
    ensureV32NodeFields(defaultTarget);
    defaultTarget.last_executed_tool_calls = executedToolCalls;
    if (executedToolCalls.length) {
      defaultTarget.ai_reasoning = defaultTarget.ai_reasoning || { last_thought: '', planned_actions: [], execution_log: [] };
      if (!Array.isArray(defaultTarget.ai_reasoning.execution_log)) defaultTarget.ai_reasoning.execution_log = [];
      executedToolCalls.forEach(entry => {
        defaultTarget.ai_reasoning.execution_log.push({ ts: entry.ts, action: `TOOL:${entry.tool}`, status: entry.status });
      });
      defaultTarget.ai_reasoning.execution_log = defaultTarget.ai_reasoning.execution_log.slice(-25);
    }
  }
  if (!state.last_zone_ai_context || typeof state.last_zone_ai_context !== 'object') {
    state.last_zone_ai_context = { focusNodeId: defaultNodeId || null };
  }
  state.last_zone_ai_context.executed_tool_calls = executedToolCalls;

  return {
    ok: executedToolCalls.every(c => c.ok),
    executed_tool_calls: executedToolCalls,
    mutated: anyMutated
  };
}

function clarifyAndResolveFocus(nodeId, text = '', opts = {}) {
  const target = _resolveToolTargetNode(nodeId);
  if (!target) return null;
  ensureV32NodeFields(target);
  const cleanText = String(text || '').trim();
  if (cleanText) {
    target.human_answer = cleanText;
    target.human_notes = target.human_notes ? `${target.human_notes.trim()}\n[Clarified]: ${cleanText}` : `[Clarified]: ${cleanText}`;
    target.ai_explanation = `${target.ai_explanation ? target.ai_explanation.trim() + ' — ' : ''}${cleanText}`.slice(0, 420);
    target.tri_modal.ai_logic = cleanText;
  }

  if (opts.goal_ref !== undefined) target.goal_ref = String(opts.goal_ref);
  if (opts.parent_goal_id !== undefined) target.parent_goal_id = opts.parent_goal_id;
  if (opts.room_cluster !== undefined) {
    target.room_cluster = String(opts.room_cluster);
    target.room = target.room_cluster;
    if (target.ai_layer) target.ai_layer.room_cluster = target.room_cluster;
  }

  const flaggedNeighbors = [];
  const oneHop = typeof getOneHopNeighbors === 'function' ? getOneHopNeighbors(target).filter(n => n && !n.is_ephemeral_focus) : [];
  const explicitNbrId = opts.flagged_neighbor_id || opts.impacted_neighbor_id || null;
  if (explicitNbrId) {
    const nbr = oneHop.find(n => n.id === explicitNbrId) || getProjectNodes(target.project_id).find(n => n.id === explicitNbrId && !n.is_ephemeral_focus);
    if (nbr) {
      const reason = opts.flagged_reason || `Clarification on "${target.human_layer?.summary || target.id}" may affect "${nbr.human_layer?.summary || nbr.id}".`;
      FOCUS_CHAT_TOOLSET.flagNeighborImpact(nbr.id, reason);
      flaggedNeighbors.push({ id: nbr.id, reason });
    }
  } else if (cleanText) {
    oneHop.forEach(nb => {
      const nbTitle = String(nb.human_layer?.summary || '').toLowerCase();
      if ((nbTitle.length >= 4 && cleanText.toLowerCase().includes(nbTitle)) || (Array.isArray(target.contradicts_ids) && target.contradicts_ids.includes(nb.id))) {
        const reason = `Clarification "${cleanText.slice(0, 80)}" impacts linked neighbor "${nb.human_layer?.summary || nb.id}".`;
        FOCUS_CHAT_TOOLSET.flagNeighborImpact(nb.id, reason);
        flaggedNeighbors.push({ id: nb.id, reason });
      }
    });
  }

  if (Array.isArray(target.projected_issues)) target.projected_issues = [];
  resolveCoThoughtPause(target, cleanText || 'Clarified and resolved', 'clarify_and_resolve_focus');
  const urgency = computeLiveUrgency(target);
  const summationGoal = computeSummationMajorGoal(target.project_id);

  let nextFocus = null;
  if (opts.advanceNext || opts.autoAdvance) {
    exitFocus({ keepActiveFocus: false, skipRender: true });
    nextFocus = selectNextUrgentFocus(state, { ignoreTempFocus: true, skipRender: Boolean(opts.skipRender) });
  }
  return {
    node: target,
    urgency,
    flagged_neighbor: flaggedNeighbors[0] || null,
    flagged_neighbors: flaggedNeighbors,
    summation_goal: summationGoal,
    next_focus: nextFocus
  };
}

function toggleWebNestedZoomOut() {
  state.web_nested_zoom_out = !state.web_nested_zoom_out;
  const btn = document.getElementById('btn_web_nested_zoom');
  if (btn) btn.classList.toggle('active', Boolean(state.web_nested_zoom_out));
  if (typeof renderWebView === 'function') renderWebView();
}

function ensureZoneTempFocusNode(userText = '') {
  const existing = getZoneTempFocusNode();
  if (existing) return existing;

  const projNodes = getProjectNodes();
  if (state.active_focus) {
    const inspected = projNodes.find(n => n.id === state.active_focus);
    if (inspected) {
      return bindZoneTempFocus(inspected.id, { reason: 'Bound active card to Zone chat', skipRender: true });
    }
  }

  const cleanText = String(userText || '').trim();
  const title = typeof synthesizeIdeaTitle === 'function'
    ? synthesizeIdeaTitle(cleanText || 'Zone Conversation')
    : (cleanText.slice(0, 48) || 'Zone Conversation');
  const id = 'temp-' + Math.random().toString(36).substring(2, 9);
  const tempNode = {
    id,
    node_id: id,
    project_id: state.active_project_id || 'Auto_Pitcher',
    node_type: 'note',
    origin_source: 'zone_temp_focus',
    is_temp_focus: true,
    type: 'task',
    room_cluster: state.zone_room_filter && state.zone_room_filter !== 'ALL' ? state.zone_room_filter : 'Focus Nodes',
    human_notes: '',
    ai_explanation: cleanText || 'Temporary conversation focus node.',
    question: '',
    human_layer: {
      summary: title,
      raw_notes: cleanText || title,
      spatial_pos: typeof computeNonOverlappingPos === 'function'
        ? computeNonOverlappingPos(projNodes, 'Focus Nodes')
        : { x: 260, y: 240, z: 0 },
      manual_override_lock: false
    },
    ai_layer: {
      room_cluster: state.zone_room_filter && state.zone_room_filter !== 'ALL' ? state.zone_room_filter : 'Focus Nodes',
      source_pointer: 'Zone:TempFocus',
      status: 'healthy',
      foreground_urgency: 2,
      helper_notes: 'Created on chat start to anchor Zone conversation.',
      edges: []
    }
  };
  ensureV32NodeFields(tempNode);
  state.nodes.push(tempNode);
  if (typeof autoOrganizeFocusNodeConnectors === 'function') autoOrganizeFocusNodeConnectors(tempNode);
  bindZoneTempFocus(tempNode.id, { reason: 'Created temporary conversation focus on chat start', skipRender: true });
  return tempNode;
}

function syncKbOnApproveOrResolve(nodeOrNodes, triggerLabel = 'approve_or_resolve', opts = {}) {
  const list = (Array.isArray(nodeOrNodes) ? nodeOrNodes : [nodeOrNodes]).filter(Boolean);
  if (!list.length) return;
  const projNodes = getProjectNodes();
  list.forEach(n => {
    ensureV32NodeFields(n);
    if (typeof autoOrganizeFocusNodeConnectors === 'function') autoOrganizeFocusNodeConnectors(n);
    if (typeof computeConnectorRelatednessForNode === 'function') computeConnectorRelatednessForNode(n, projNodes);
    if (typeof syncNodeTriModalLogic === 'function') syncNodeTriModalLogic(n);
    if (typeof recomputeDynamicRisks === 'function') recomputeDynamicRisks(n);
    if (typeof computeLiveUrgency === 'function') computeLiveUrgency(n);
  });
  if (typeof indexDocumentMemorySections === 'function') indexDocumentMemorySections(state.nodes);
  if (typeof evaluatePredictiveBlindSpots === 'function') evaluatePredictiveBlindSpots();
  if (typeof stepWebAiLayout === 'function') stepWebAiLayout('urgency_updated', { skipRender: true });
  if (typeof recordAiWebEvent === 'function' && list[0]) {
    recordAiWebEvent(triggerLabel, list[0].id, humanizeSymbolName(list[0].human_layer?.summary || list[0].id));
  }
  if (!opts.skipSync && typeof syncState === 'function') syncState();
  if (!opts.skipRender) {
    if (typeof renderWebView === 'function') renderWebView();
    if (typeof renderRoomsTabs === 'function') renderRoomsTabs();
    if (typeof renderRoomsWikiCard === 'function') renderRoomsWikiCard();
    if (typeof renderRoomsQueueList === 'function') renderRoomsQueueList();
    if (typeof renderEmotionView === 'function') renderEmotionView();
  }
}

function buildZoneAiContextBudget(focusNode, connectedNeighborhoodIds = [], opts = {}) {
  const maxNeighbors = opts.maxNeighbors || 6;
  const maxRules = opts.maxRules || 8;
  const maxHistoryMsgs = opts.maxHistoryMsgs || 4;
  const maxHistoryChars = opts.maxHistoryChars || 900;
  const interactionMemory = typeof getInteractionMemory === 'function' ? getInteractionMemory() : null;
  const interactionStyleSummary = interactionMemory ? interactionMemory.prompt_directive : '';
  const toolsetSpec = typeof buildFocusChatToolsetPromptSpec === 'function'
    ? buildFocusChatToolsetPromptSpec(focusNode ? focusNode.id : '')
    : '';

  if (!focusNode) {
    return {
      focusSummary: 'None',
      oneHopSummary: 'None',
      activeRulesSummary: 'None',
      recentHistory: '',
      scopedNeighbors: [],
      interactionMemory,
      interactionStyleSummary,
      toolsetSpec
    };
  }
  ensureV32NodeFields(focusNode);
  const allowedSet = new Set(Array.isArray(connectedNeighborhoodIds) ? connectedNeighborhoodIds : []);
  const scores = focusNode.connectors?.closeness_scores || {};
  const scopedNeighbors = (typeof getOneHopNeighbors === 'function' ? getOneHopNeighbors(focusNode) : [])
    .filter(n => allowedSet.size === 0 || allowedSet.has(n.id))
    .sort((a, b) => (scores[b.id] || 0) - (scores[a.id] || 0))
    .slice(0, maxNeighbors);

  const oneHopSummary = scopedNeighbors.map(nb => {
    const flag = nb.ai_layer?.connector_alert ? ` [FLAG: ${nb.ai_layer.connector_alert}]` : '';
    const lockTag = nb.lean_locked ? ' 🔒LeanLocked' : '';
    const stageTag = nb.stage_state ? `, stage: ${nb.stage_state}` : '';
    const snippet = String(nb.story_meaning?.plain_meaning || nb.ai_explanation || nb.human_layer?.raw_notes || '').replace(/\s+/g, ' ').slice(0, 180);
    return `- ${humanizeSymbolName(nb.human_layer?.summary || nb.id)} (id: ${nb.id}, room: ${nb.ai_layer?.room_cluster || 'General'}, status: ${nb.ai_layer?.status || 'healthy'}${stageTag}${lockTag})${flag}: ${snippet}`;
  }).join('\n') || 'None (isolated node)';

  const rawRuleCandidates = [
    ...((focusNode.cognitive && focusNode.cognitive.human_intent_notes) || []),
    ...String(focusNode.human_notes || '').split(/\n+/),
    ...scopedNeighbors.flatMap(nb => ((nb.cognitive && nb.cognitive.human_intent_notes) || []).slice(0, 2))
  ];
  const seenRules = new Set();
  const activeRules = [];
  for (const r of rawRuleCandidates) {
    const clean = String(r || '').replace(/^[\s•✅\-*]+/, '').trim();
    if (!clean || clean.length < 4) continue;
    const key = clean.toLowerCase();
    if (seenRules.has(key)) continue;
    seenRules.add(key);
    activeRules.push(`• ${clean}`);
    if (activeRules.length >= maxRules) break;
  }

  const rawMsgs = Array.isArray(focusNode.chat_history) ? focusNode.chat_history.slice(-maxHistoryMsgs) : [];
  let histTotal = 0;
  const histLines = [];
  for (let i = rawMsgs.length - 1; i >= 0; i--) {
    const m = rawMsgs[i];
    const line = `${String(m.role || 'user').toUpperCase()}: ${String(m.text || '').replace(/\s+/g, ' ').slice(0, 260)}`;
    if (histTotal + line.length > maxHistoryChars && histLines.length > 0) break;
    histLines.unshift(line);
    histTotal += line.length;
  }

  return {
    focusSummary: String(focusNode.ai_explanation || focusNode.human_layer?.raw_notes || '').slice(0, 420),
    oneHopSummary,
    activeRulesSummary: activeRules.join('\n') || 'None',
    recentHistory: histLines.join('\n'),
    scopedNeighbors,
    interactionMemory,
    interactionStyleSummary,
    toolsetSpec
  };
}


function getSelectedFocusNodes() {
  const projNodes = getProjectNodes();
  const byId = new Map(projNodes.map(n => [n.id, n]));
  const ids = Array.isArray(state.selected_focus_ids) ? state.selected_focus_ids : [];
  const list = ids.map(id => byId.get(id)).filter(Boolean);
  if (list.length > 0) return list;
  const single = getActiveFocusNode();
  return single ? [single] : [];
}

function toggleMultiFocusNode(nodeId) {
  if (!nodeId) return;
  if (!Array.isArray(state.selected_focus_ids)) state.selected_focus_ids = [];
  const primary = state.active_focus || state.zone_pinned_id || null;
  if (state.selected_focus_ids.length === 0 && primary && primary !== nodeId) {
    state.selected_focus_ids.push(primary);
  }
  const idx = state.selected_focus_ids.indexOf(nodeId);
  if (idx >= 0) {
    state.selected_focus_ids.splice(idx, 1);
  } else {
    state.selected_focus_ids.push(nodeId);
  }
  if (state.selected_focus_ids.length > 0) {
    const nextPrimary = state.selected_focus_ids.includes(state.active_focus)
      ? state.active_focus
      : state.selected_focus_ids[0];
    state.active_focus = nextPrimary;
    state.activeFocusNodeId = nextPrimary;
    state.focusNodeId = nextPrimary;
    if (!state.zone_topic_locked) state.zone_pinned_id = nextPrimary;
  }
  if (typeof renderAll === 'function') renderAll();
}

function selectMultiFocusIds(ids = []) {
  const projSet = new Set(getProjectNodes().map(n => n.id));
  const clean = Array.from(new Set((ids || []).filter(id => projSet.has(id))));
  state.selected_focus_ids = clean;
  if (clean.length > 0) {
    state.active_focus = clean[0];
    state.activeFocusNodeId = clean[0];
    state.focusNodeId = clean[0];
    if (!state.zone_topic_locked) state.zone_pinned_id = clean[0];
  }
  if (typeof renderAll === 'function') renderAll();
}

function clearMultiFocusSelection() {
  const primary = state.active_focus || state.zone_pinned_id || null;
  state.selected_focus_ids = primary ? [primary] : [];
  if (typeof renderAll === 'function') renderAll();
}

function applyBatchZoneEdit(actionType, overrideValue = '') {
  const selected = getSelectedFocusNodes();
  if (!selected.length) return { count: 0 };

  const noteInputEl = document.getElementById('zone_batch_note_input');
  const roomInputEl = document.getElementById('zone_batch_room_input');
  const noteText = String(overrideValue || (noteInputEl ? noteInputEl.value : '') || '').trim();
  const roomText = String(overrideValue || (roomInputEl ? roomInputEl.value : '') || '').trim();

  let updatedCount = 0;
  selected.forEach(node => {
    ensureV32NodeFields(node);
    if (actionType === 'append_note' && noteText) {
      node.human_notes = node.human_notes ? `${node.human_notes.trim()}\n• ${noteText}` : `• ${noteText}`;
      node.tri_modal.human_text = node.human_notes;
      node.cognitive = node.cognitive || {};
      node.cognitive.human_intent_notes = node.human_notes.split(/\n+/).filter(Boolean);
      updatedCount++;
    } else if (actionType === 'replace_note' && noteText) {
      node.human_notes = noteText;
      node.tri_modal.human_text = noteText;
      node.cognitive = node.cognitive || {};
      node.cognitive.human_intent_notes = noteText.split(/\n+/).filter(Boolean);
      updatedCount++;
    } else if (actionType === 'move_room' && roomText) {
      node.room = roomText;
      node.room_cluster = roomText;
      node.ai_layer.room_cluster = roomText;
      updatedCount++;
    } else if (actionType === 'resolve_all') {
      if (typeof syncNodeTriModalLogic === 'function') syncNodeTriModalLogic(node, { foldLatestChat: true });
      if (Array.isArray(node.projected_issues) && node.projected_issues.length) {
        node.resolved_issues = Array.from(new Set([...(node.resolved_issues || []), ...node.projected_issues]));
        node.projected_issues = [];
      }
      node.resolved = true;
      node.question_answered = true;
      node.proposed_resolved = false;
      node.human_focus_override = false;
      node.question = '';
      node.active_question = '';
      if (node.cognitive) node.cognitive.active_question = '';
      node.verify_emotion.status = 'PASS';
      node.ai_layer.status = 'healthy';
      updatedCount++;
    } else if (actionType === 'defer_all') {
      node.deferred = !node.deferred;
      node.skipped = node.deferred;
      updatedCount++;
    } else if (actionType === 'link_together') {
      selected.forEach(other => {
        if (other.id === node.id || isDisjointLocked(node.id, other.id)) return;
        if (!node.ai_layer.edges.includes(other.id)) node.ai_layer.edges.push(other.id);
        if (!node.topology.outputs_to.includes(other.id)) node.topology.outputs_to.push(other.id);
        if (!other.topology.inputs_from.includes(node.id)) other.topology.inputs_from.push(node.id);
      });
      updatedCount++;
    }
    computeLiveUrgency(node);
    touchNodeSyncMeta(node, 'human_zone_batch_edit');
  });

  if (updatedCount > 0) {
    if (noteInputEl && (actionType === 'append_note' || actionType === 'replace_note')) noteInputEl.value = '';
    const thread = getActiveZoneChatThread(selected[0]);
    if (Array.isArray(thread)) {
      thread.push({
        role: 'ai',
        text: `✅ Applied "${actionType.replace(/_/g, ' ')}" across ${updatedCount} selected card(s).`,
        pseudocode: '',
        staged_fix: ''
      });
    }
    syncState();
    renderAll();
  }
  return { count: updatedCount, actionType };
}

function autoOrganizeFocusNodeConnectors(node) {
  if (!node) return [];
  ensureV32NodeFields(node);
  if (typeof evaluateIfThenPathAndUrgency === 'function') {
    evaluateIfThenPathAndUrgency(node.project_id || state.active_project_id, { skipRender: true });
  }
  const projNodes = getProjectNodes(node.project_id).filter(n => n.id !== node.id && n.node_type !== 'raw_anchor' && !n.archived);
  const stopWords = new Set(['that', 'this', 'with', 'from', 'into', 'when', 'what', 'where', 'which', 'should', 'would', 'could', 'function', 'node', 'card', 'project', 'system', 'using', 'have', 'will']);
  const baseText = `${node.human_layer?.summary || ''} ${node.human_layer?.raw_notes || ''} ${node.human_notes || ''} ${node.ai_layer?.code_snippet || ''}`.toLowerCase();
  const baseWords = Array.from(new Set(baseText.split(/\W+/).filter(w => w.length >= 4 && !stopWords.has(w))));

  const alreadyLinked = new Set([
    ...(node.ai_layer?.edges || []),
    ...(node.topology?.outputs_to || []),
    ...(node.topology?.inputs_from || [])
  ]);

  const scored = [];
  projNodes.forEach(other => {
    if (isDisjointLocked(node.id, other.id) || alreadyLinked.has(other.id)) return;
    const otherSym = String(other.human_layer?.summary || '').trim().toLowerCase();
    const otherText = `${otherSym} ${other.human_layer?.raw_notes || ''} ${other.human_notes || ''} ${other.ai_layer?.code_snippet || ''}`.toLowerCase();
    let score = 0;
    if (otherSym.length >= 4 && baseText.includes(otherSym)) score += 3;
    const nodeSym = String(node.human_layer?.summary || '').trim().toLowerCase();
    if (nodeSym.length >= 4 && otherText.includes(nodeSym)) score += 3;
    baseWords.forEach(w => {
      if (otherText.includes(w)) score += 1;
    });
    if (score >= 3) scored.push({ other, score });
  });

  if (!Array.isArray(state.ghost_edges)) state.ghost_edges = [];
  scored.sort((a, b) => b.score - a.score);
  scored.slice(0, 4).forEach(({ other, score }) => {
    const exists = state.ghost_edges.some(ge =>
      (ge.from === node.id && ge.to === other.id) || (ge.from === other.id && ge.to === node.id)
    );
    if (!exists) {
      state.ghost_edges.push({
        from: node.id,
        to: other.id,
        reason: 'Suggested (shared terms)',
        score,
        ghost: true
      });
    }
  });

  if (!node.human_layer.manual_override_lock) {
    node.human_layer.spatial_pos = computeNonOverlappingPos(node.ai_layer.edges, node.ai_layer.room_cluster);
  }
  evaluateProblemConnectors();
  return getOneHopNeighbors(node);
}

function createFocusNodeFromPasteOrPrompt() {
  const rawEl = document.getElementById('raw_input');
  let rawText = rawEl ? rawEl.value.trim() : '';
  if (!rawText) {
    const prompted = prompt('Enter title or idea for your new Focus Node:');
    if (!prompted || !prompted.trim()) return;
    rawText = prompted.trim();
  } else if (rawEl) {
    rawEl.value = '';
    localStorage.setItem('penny_brain_dump', '');
  }
  const projectNodes = getProjectNodes();
  const inferred = (heuristicGnosisSplit(rawText, projectNodes) || [])[0] || {
    summary: synthesizeIdeaTitle(rawText),
    raw_notes: rawText,
    type: 'task',
    room_cluster: 'Focus Nodes',
    related_node_ids: []
  };
  const id = 'focus-' + Math.random().toString(36).substring(2, 9);
  const newNode = {
    id,
    node_id: id,
    project_id: state.active_project_id,
    node_type: inferred.type === 'function' ? 'code_unit' : 'task',
    raw_parent_id: null,
    type: inferred.type || 'task',
    human_layer: {
      summary: inferred.summary || synthesizeIdeaTitle(rawText),
      raw_notes: rawText,
      spatial_pos: { x: 300, y: 300, z: 0 },
      manual_override_lock: false
    },
    ai_layer: {
      room_cluster: inferred.room_cluster || 'Focus Nodes',
      source_pointer: 'Direct Focus Creation',
      status: 'healthy',
      foreground_urgency: 2,
      helper_notes: inferred.helper_notes || '',
      edges: (inferred.related_node_ids || []).slice()
    }
  };
  ensureV32NodeFields(newNode);
  state.nodes.push(newNode);
  autoOrganizeFocusNodeConnectors(newNode);
  touchNodeSyncMeta(newNode, 'human_zone_input');
  selectFocus(newNode.id);
}

function clearFocusSelection() {
  state.active_focus = null;
  state.activeFocusNodeId = null;
  state.focusNodeId = null;
  state.zone_pinned_id = null;
  state.zone_temp_focus_id = null;
  localStorage.removeItem('exocortex_zone_pinned_id');
  localStorage.removeItem('exocortex_zone_temp_focus_id');
  renderAll();
}

function getOneHopNeighbors(node) {
  if (!node) return [];
  ensureV32NodeFields(node);
  const projNodes = getProjectNodes(node.project_id);
  const directIds = new Set([
    ...(node.ai_layer?.edges || []),
    ...(node.topology?.inputs_from || []),
    ...(node.topology?.outputs_to || []),
    ...(node.raw_parent_id ? [node.raw_parent_id] : [])
  ]);
  projNodes.forEach(other => {
    if (other.id === node.id) return;
    if ((other.ai_layer?.edges || []).includes(node.id) ||
        (other.topology?.inputs_from || []).includes(node.id) ||
        (other.topology?.outputs_to || []).includes(node.id) ||
        other.raw_parent_id === node.id) {
      directIds.add(other.id);
    }
  });
  directIds.delete(node.id);
  return projNodes.filter(n => directIds.has(n.id) && !isDisjointLocked(node.id, n.id));
}

function runEphemeralPreflightCheck(node, userText) {
  const rules = ((node.human_notes || '').split(/\n+/).concat((node.cognitive && node.cognitive.human_intent_notes) || [])).map(s => s.trim()).filter(Boolean);
  const tokens = String(userText || '').toLowerCase().split(/\W+/).filter(w => w.length >= 4);
  const matchedRules = rules.filter(r => tokens.some(t => r.toLowerCase().includes(t)));
  // Rule 4: Strictly limit related nodes to 1-hop connected neighbors
  const oneHopNeighbors = getOneHopNeighbors(node);
  const relatedNodes = oneHopNeighbors.map(n => humanizeSymbolName(n.human_layer?.summary || n.id));
  return {
    rulesCount: rules.length + (node.ai_layer?.code_snippet ? 1 : 0),
    matchedRules: matchedRules.slice(0, 4),
    relatedNodes,
    oneHopNeighbors
  };
}

function findSimilarNodesForConsolidation(node) {
  if (!node || node.type === 'function' || node.node_type === 'function' || node.node_type === 'code_unit') return [];
  const allowedTypes = new Set(['raw_anchor', 'note', 'task', undefined]);
  if (!allowedTypes.has(node.node_type)) return [];
  const projNodes = getProjectNodes(node.project_id).filter(n =>
    n.id !== node.id &&
    !n.archived &&
    n.node_type !== 'archived' &&
    n.type !== 'function' &&
    n.node_type !== 'function' &&
    n.node_type !== 'code_unit' &&
    allowedTypes.has(n.node_type)
  );
  const baseText = `${node.human_layer?.summary || ''} ${node.human_layer?.raw_notes || ''} ${node.human_notes || ''}`.toLowerCase();
  const baseWords = Array.from(new Set(baseText.split(/\W+/).filter(w => w.length >= 4)));
  if (baseWords.length < 3) return [];
  return projNodes.filter(other => {
    const otherText = `${other.human_layer?.summary || ''} ${other.human_layer?.raw_notes || ''} ${other.human_notes || ''}`.toLowerCase();
    const otherWords = Array.from(new Set(otherText.split(/\W+/).filter(w => w.length >= 4)));
    if (otherWords.length < 3) return false;
    const otherSet = new Set(otherWords);
    const hits = baseWords.filter(w => otherSet.has(w)).length;
    const minLen = Math.min(baseWords.length, otherWords.length);
    return (hits / minLen) >= 0.78;
  });
}

function mergeAndArchiveDuplicates(nodeId) {
  const node = state.nodes.find(n => n.id === nodeId);
  if (!node) return;
  const dupes = findSimilarNodesForConsolidation(node);
  if (!dupes.length) return;
  const mergedLines = dupes.map(d => `• [Merged from "${humanizeSymbolName(d.human_layer?.summary || d.id)}"] ${d.human_notes || d.human_layer?.raw_notes || ''}`).filter(Boolean);
  if (mergedLines.length) {
    node.human_notes = node.human_notes ? `${node.human_notes.trim()}\n${mergedLines.join('\n')}` : mergedLines.join('\n');
    node.cognitive = node.cognitive || {};
    node.cognitive.human_intent_notes = node.human_notes.split(/\n+/).filter(Boolean);
  }
  const dupeIds = new Set(dupes.map(d => d.id));
  dupes.forEach(d => {
    d.archived = true;
    d.node_type = 'archived';
    markNodeDeletedId(d.id);
  });
  state.nodes = state.nodes.filter(n => !dupeIds.has(n.id));
  if (typeof recomputeDynamicRisks === 'function') recomputeDynamicRisks(node);
  syncState();
  renderAll();
}

function autoResizeChatInput(el) {
  if (!el) return;
  el.style.height = '24px';
  const nextHeight = Math.min(el.scrollHeight, 180);
  el.style.height = nextHeight + 'px';
  el.style.overflowY = el.scrollHeight > 180 ? 'auto' : 'hidden';
}

function recomputeDynamicRisks(node) {
  if (!node || !Array.isArray(node.projected_issues)) return;
  const approvedText = ((node.human_notes || '') + ' ' + ((node.cognitive && node.cognitive.human_intent_notes) || []).join(' ')).toLowerCase();
  if (!approvedText.trim()) return;
  node.projected_issues = node.projected_issues.filter(risk => {
    const words = String(risk || '').toLowerCase().split(/\W+/).filter(w => w.length >= 4);
    if (words.length < 2) return true;
    const matches = words.filter(w => approvedText.includes(w));
    return matches.length < Math.min(3, Math.ceil(words.length * 0.5));
  });
}

function applyZoneStagedFix() {
  const id = state.zone_pinned_id || state.active_focus || (state.nodes[0] && state.nodes[0].id);
  if (id) applySuggestedFix(id);
}

function toggleZoneDetailsDrawer() {
  state.zone_details_expanded = !state.zone_details_expanded;
  renderPinnedZoneCard();
}

function isMacroProjectQuery(text) {
  const s = String(text || '').trim().toLowerCase();
  if (!s) return false;
  return /^(where are we|what do we need to work on|what should we work on|status|project status|overview|next steps|project summary)\b/i.test(s) ||
    /\b(where are we in the project|what do we need to work on|what should we work on next|project overview|overall status)\b/i.test(s);
}

function answerMacroProjectStatus(node, userText) {
  const projNodes = getProjectNodes();
  const rooms = Array.from(new Set(projNodes.map(n => n.ai_layer?.room_cluster || 'Unclustered')));
  const urgentCards = projNodes.filter(n => getEmotionState(n).score >= 7 || ['broken', 'spec_conflict'].includes(n.ai_layer?.status));
  const passedCards = projNodes.filter(n => n.verify_emotion?.status === 'PASS');
  const openQuestions = projNodes.filter(n => n.question && n.question.trim() && n.verify_emotion?.status !== 'PASS');

  const topUrgentNames = urgentCards.slice(0, 4).map(n => humanizeSymbolName(n.human_layer?.summary || n.id));
  const topQuestionCard = openQuestions[0] || urgentCards[0] || projNodes[0];
  const nextStepHint = topQuestionCard
    ? `Next recommended focus: "${humanizeSymbolName(topQuestionCard.human_layer?.summary || topQuestionCard.id)}" (${topQuestionCard.ai_layer?.room_cluster || 'General'})${topQuestionCard.question ? ` — Blocking question: ${topQuestionCard.question}` : ''}.`
    : 'All cards are currently healthy. Add a new idea or run a build test.';

  const reply = [
    `🗺️ Project Status (${state.active_project_id || 'Auto_Pitcher'}): ${projNodes.length} active card(s) across ${rooms.length} room(s) (${passedCards.length} verified PASS, ${urgentCards.length} high-priority).`,
    urgentCards.length ? `🔴 Needs Attention: ${topUrgentNames.join(', ')}.` : `🟢 No critical blockers flagged across rooms.`,
    `🎯 ${nextStepHint}`
  ].join('\n\n');

  node.chat_history.push({ role: 'user', text: userText, images: [], files: [] });
  node.chat_history.push({ role: 'ai', text: reply, pseudocode: '', staged_fix: '' });
  syncState();
  renderPinnedZoneCard();
}

function buildNodeSituationSnapshot(node) {
  if (!node) return null;
  const urgRes = (typeof computeLiveUrgency === 'function') ? computeLiveUrgency(node) : null;
  const eb = (urgRes && urgRes.emotion_breakdown) || node.emotion_breakdown || {
    score: (urgRes && typeof urgRes.score === 'number') ? urgRes.score : 1,
    tier: 'HEALTHY',
    drivers: [],
    connection_story: '',
    resolution_paths: [],
    fan_out_muted: Boolean(node.fan_out_muted)
  };
  const recentTrace = Array.isArray(node.state_trace) ? node.state_trace.slice(-5) : [];
  const drivers = Array.isArray(eb.drivers) ? eb.drivers : [];
  const hasDrift = recentTrace.some(t => t && t.drift === true) || drivers.some(d => {
    const txt = typeof d === 'string' ? d : String((d && (d.code || d.label)) || '');
    return /STATE_DRIFT/i.test(txt);
  });
  const projNodes = typeof getProjectNodes === 'function' ? getProjectNodes(node.project_id) : (state.nodes || []);
  const byId = new Map(projNodes.map(n => [n.id, n]));
  const mapNeighbor = (eid) => {
    const t = byId.get(eid);
    return t
      ? {
          id: t.id,
          title: humanizeSymbolName(t.human_layer?.summary || t.id),
          room: t.ai_layer?.room_cluster || t.room || 'General',
          status: t.ai_layer?.status || 'healthy'
        }
      : { id: eid, title: String(eid), room: 'Unknown', status: 'unknown' };
  };
  const inputsFrom = Array.from(new Set((node.topology?.inputs_from || node.connectors?.used_by || []).filter(Boolean))).slice(0, 6).map(mapNeighbor);
  const outputsTo = Array.from(new Set((node.topology?.outputs_to || node.connectors?.uses || node.ai_layer?.edges || []).filter(Boolean))).slice(0, 6).map(mapNeighbor);
  const edgesList = Array.from(new Set((node.ai_layer?.edges || []).filter(Boolean))).slice(0, 8).map(mapNeighbor);
  const contradictsList = Array.from(new Set((node.contradicts_ids || []).filter(Boolean))).slice(0, 6).map(mapNeighbor);
  const unresolvedIssues = Array.isArray(node.projected_issues) ? node.projected_issues.filter(Boolean) : [];
  const hasOpenBlocker = Boolean(
    eb.tier === 'BLOCKER' ||
    node.conflict_reason ||
    node.ai_layer?.connector_alert ||
    unresolvedIssues.length > 0 ||
    drivers.some(d => {
      const txt = typeof d === 'string' ? d : String((d && (d.code || d.label)) || '');
      return /BLOCKER|CONFLICT|DRIFT/i.test(txt);
    })
  );
  const rawParentNode = node.raw_parent_id ? byId.get(node.raw_parent_id) : null;

  const snapshot = {
    lifecycle_state: node.lifecycle_state || 'RAW_INTAKE',
    sub_state: node.sub_state || 'CHECKING',
    stage_state: node.stage_state || 'RAW_INTAKE',
    lean_locked: Boolean(node.lean_locked),
    question_type: node.question_type || 'PREF',
    state_trace: { recent: recentTrace, has_drift: hasDrift },
    emotion_breakdown: {
      score: typeof eb.score === 'number' ? eb.score : ((urgRes && typeof urgRes.score === 'number') ? urgRes.score : 1),
      tier: eb.tier || 'HEALTHY',
      drivers,
      connection_story: eb.connection_story || '',
      resolution_paths: Array.isArray(eb.resolution_paths) ? eb.resolution_paths : [],
      fan_out_muted: Boolean(eb.fan_out_muted)
    },
    location: {
      room_cluster: node.ai_layer?.room_cluster || node.room || 'General',
      source_pointer: node.ai_layer?.source_pointer || '',
      docMemoryRef: node.docMemoryRef || null,
      webLayout: node.webLayout || null,
      fn_code_pointer: node.micro_summary?.fn_code_pointer || ''
    },
    web_links: {
      inputs_from: inputsFrom,
      outputs_to: outputsTo,
      edges: edgesList,
      contradicts_ids: contradictsList
    },
    neighbors: { inputs_from: inputsFrom, outputs_to: outputsTo },
    story_context: {
      story_meaning: node.story_meaning || {},
      raw_parent_id: node.raw_parent_id || null,
      raw_parent_title: rawParentNode ? humanizeSymbolName(rawParentNode.human_layer?.summary || rawParentNode.id) : null,
      active_goal: node.micro_summary?.ai_goal || state.focus_context_state?.why_here_reason || node.story_meaning?.plain_meaning || ''
    },
    tri_modal: node.tri_modal || {},
    micro_summary: node.micro_summary || {},
    unresolved: {
      projected_issues: unresolvedIssues,
      conflict_reason: node.conflict_reason || null,
      human_notes: String(node.human_notes || '').trim()
    },
    has_open_blocker: hasOpenBlocker
  };
  node.situation_snapshot = snapshot;
  return snapshot;
}

function synthesizeSituationQuestion(node) {
  if (!node) return '';
  const snap = buildNodeSituationSnapshot(node);
  const title = humanizeSymbolName(node.human_layer?.summary || node.id);

  if (snap.lifecycle_state === 'VERIFIED_DONE' && !snap.state_trace.has_drift && !snap.has_open_blocker) {
    node.question = '';
    node.active_question = '';
    if (node.cognitive) node.cognitive.active_question = '';
    node.question_answered = true;
    return '';
  }

  if (snap.state_trace.has_drift) {
    const driftEntry = [...snap.state_trace.recent].reverse().find(t => t && t.drift === true);
    if (driftEntry) {
      return `State drift detected on "${title}" (${driftEntry.from} → ${driftEntry.to} via "${driftEntry.trigger}"): should we revert to ${driftEntry.from} or update the spec?`;
    }
    return `State mismatch flagged on "${title}": should this transition stay in the spec?`;
  }

  if (node.conflict_reason) {
    return `Contradiction on "${title}": ${node.conflict_reason} — which rule should win?`;
  }

  const unboundIfs = Array.isArray(node.logic_contract?.unbound_ifs) ? node.logic_contract.unbound_ifs : [];
  if (unboundIfs.length > 0) {
    return `Missing prerequisite for "${title}": nothing produces "${unboundIfs.slice(0, 2).join(', ')}" yet — where should it come from?`;
  }

  if (snap.unresolved.projected_issues.length > 0) {
    return `How should "${title}" guard against "${snap.unresolved.projected_issues[0]}"?`;
  }

  return '';
}

function autoGrillNodeOnFocus(node) {
  if (!node) return;
  ensureV32NodeFields(node);
  const snap = buildNodeSituationSnapshot(node);
  if (snap.lifecycle_state === 'VERIFIED_DONE' && !snap.state_trace.has_drift && !snap.has_open_blocker) {
    node.question = '';
    node.active_question = '';
    if (node.cognitive) node.cognitive.active_question = '';
    node.question_answered = true;
    return;
  }
  if (node.resolved === true || node.verify_emotion?.status === 'PASS' || snap.emotion_breakdown.score === 1) {
    if (!snap.state_trace.has_drift && !snap.has_open_blocker) return;
  }
  if (!Array.isArray(node.chat_history)) node.chat_history = [];
  if (node.chat_history.length > 0) return;

  const title = humanizeSymbolName(node.human_layer?.summary || node.id);
  let grillQuestion = (node.question || '').trim();
  if (!grillQuestion || isAutoPlaceholderQuestion(grillQuestion)) {
    grillQuestion = synthesizeSituationQuestion(node);
  }
  const hasRealProblem = Boolean(
    node.conflict_reason ||
    snap.state_trace.has_drift ||
    node.lean_check?.status === 'FAILED' ||
    (Array.isArray(node.logic_contract?.unbound_ifs) && node.logic_contract.unbound_ifs.length > 0) ||
    snap.unresolved.projected_issues.length > 0 ||
    (node.question && !isAutoPlaceholderQuestion(node.question))
  );
  if (!grillQuestion || !hasRealProblem) {
    node.question = '';
    node.active_question = '';
    if (node.cognitive) node.cognitive.active_question = '';
    return;
  }

  node.question = grillQuestion;
  node.active_question = grillQuestion;
  if (node.cognitive) node.cognitive.active_question = grillQuestion;

  node.chat_history.push({
    role: 'ai',
    text: `🧩 Logic Question (${title}):\n${grillQuestion}`,
    pseudocode: '',
    staged_fix: node.suggested_fix || ''
  });
}

// === PENNY CHAT CONSTITUTION & 5-FUNCTION DETERMINISTIC ACTIVATION ROUTER (V3.3.4) ===
const PENNY_CHAT_CONSTITUTION = Object.freeze({
  version: '3.3.4',
  splitBeforeLlm: true,
  silentDeclineDrop: true,
  defaultEditScope: {
    target: 'focus_node_only',
    subNodesOnExplicitRequest: true,
    neighborImpactMode: 'flag_only'
  },
  clarifyingQuestionPolicy: 'only_when_genuinely_ambiguous',
  maxChatSentences: 3
});

function toggleZoneConnectorsExpanded() {
  state.zone_connectors_expanded = !state.zone_connectors_expanded;
  renderPinnedZoneCard();
}

function getActiveZoneChatThread(focusNode = null) {
  if (focusNode) {
    if (!Array.isArray(focusNode.chat_history)) focusNode.chat_history = [];
    return focusNode.chat_history;
  }
  if (!Array.isArray(state.zone_global_chat)) state.zone_global_chat = [];
  return state.zone_global_chat;
}

function isRawNotePaste(text, attachments = []) {
  if (attachments && attachments.length > 0) return false;
  const trimmed = String(text || '').trim();
  if (!trimmed) return false;
  if (parseApprovalCommand(trimmed).matched) return false;
  if (isMacroProjectQuery(trimmed)) return false;
  if (/^(?:split|notes|braindump)\s*:/i.test(trimmed)) return true;

  const units = splitStoryIntoRuleItems(trimmed);
  if (units.length >= 2) return true;

  const explicitLines = trimmed.split(/\r?\n+/).map(l => l.trim()).filter(Boolean);
  if (explicitLines.length >= 2) return true;

  const hasMultiLineList = /\r?\n/.test(trimmed) && /(?:^|\r?\n)\s*(?:#{1,6}\s+|[-*•]\s+|\d+[.)]\s+|Rule\s+\d+)/i.test(trimmed);
  if (hasMultiLineList) return true;

  const focusNode = getActiveFocusNode();
  if (!focusNode && trimmed.length >= 120 && !trimmed.endsWith('?')) return true;
  return false;
}

function parseApprovalCommand(text) {
  const raw = String(text || '').trim();
  const batch = state.active_split_batch || [];
  if (!raw || batch.length === 0) return { matched: false, approved: [], declined: [] };

  const hasActionWord = /\b(approve|accept|keep|yes|decline|reject|drop|skip|no)\b/i.test(raw);
  if (!hasActionWord) return { matched: false, approved: [], declined: [] };

  const pendingIndices = batch.filter(b => b.status === 'pending').map(b => b.index);
  if (pendingIndices.length === 0) return { matched: false, approved: [], declined: [] };

  const approved = new Set();
  const declined = new Set();

  if (/\b(?:approve|accept|keep)\s+all\b/i.test(raw)) {
    pendingIndices.forEach(i => approved.add(i));
  }
  if (/\b(?:decline|reject|drop)\s+all\b/i.test(raw)) {
    pendingIndices.forEach(i => declined.add(i));
  }

  const clauses = raw.split(/[.;\n]+/).map(c => c.trim()).filter(Boolean);
  clauses.forEach(clause => {
    const segments = clause.match(/\b(?:approve|accept|keep|yes|decline|reject|drop|skip|no)\b.*?(?=\b(?:approve|accept|keep|yes|decline|reject|drop|skip|no)\b|$)/gi) || [];
    segments.forEach(seg => {
      const nums = (seg.match(/\b\d+\b/g) || [])
        .map(n => parseInt(n, 10))
        .filter(n => n >= 1 && n <= batch.length);
      if (!nums.length) return;
      if (/^(?:decline|reject|drop|skip|no)\b/i.test(seg.trim())) {
        nums.forEach(n => { approved.delete(n); declined.add(n); });
      } else if (/^(?:approve|accept|keep|yes)\b/i.test(seg.trim())) {
        nums.forEach(n => { declined.delete(n); approved.add(n); });
      }
    });
  });

  if (approved.size === 0 && declined.size === 0) {
    return { matched: false, approved: [], declined: [] };
  }
  return {
    matched: true,
    approved: Array.from(approved).sort((a, b) => a - b),
    declined: Array.from(declined).sort((a, b) => a - b)
  };
}

// Router Function 1: Deterministic non-LLM structural split into numbered 1..N chat candidates
function deterministicSplitNodes(rawText, opts = {}) {
  const cleanedRaw = String(rawText || '').replace(/^(?:split|notes|braindump)\s*:\s*/i, '').trim();
  if (!cleanedRaw) return { batch: [], stagedNodes: [] };

  const projectNodes = getProjectNodes();
  const focusNode = getActiveFocusNode();
  const anchorNode = cleanedRaw.length > 60 ? persistRawAnchor(cleanedRaw, 'human_zone_input') : null;
  const storyItems = splitStoryIntoRuleItems(cleanedRaw);
  detectStoryBatchContradictions(storyItems, projectNodes);

  const batchId = 'batch-' + Math.random().toString(36).substring(2, 8);
  const stagedNodes = [];
  const batch = [];
  const stagedIdByStoryId = new Map();
  storyItems.forEach(item => {
    stagedIdByStoryId.set(item.id, 'staged-' + Math.random().toString(36).substring(2, 9));
  });

  storyItems.forEach((item, idx) => {
    const id = stagedIdByStoryId.get(item.id);
    const isConflict = item.kind === 'conflict' && Boolean(item.conflict_reason);
    const conflictTargets = (item.contradicts_ids || []).map(sid => stagedIdByStoryId.get(sid) || sid).filter(Boolean);
    const parentId = (focusNode ? focusNode.id : null) || (anchorNode ? anchorNode.id : null);
    const stagedNode = {
      id,
      node_id: id,
      project_id: state.active_project_id,
      node_type: isConflict ? 'frustration' : 'task',
      raw_parent_id: parentId,
      type: isConflict ? 'claim' : 'task',
      question: isConflict
        ? `⚠️ Contradiction detected on "${item.title}": ${item.conflict_reason} Which rule should win?`
        : (item.question || ''),
      projected_issues: isConflict ? [item.conflict_reason] : [],
      conflict_reason: item.conflict_reason || null,
      contradicts_ids: conflictTargets,
      story_kind: item.kind,
      human_layer: {
        summary: item.title,
        raw_notes: item.raw_text,
        spatial_pos: { x: 120 + idx * 290, y: 140 + (isConflict ? 40 : 0), z: 0 },
        manual_override_lock: false
      },
      ai_layer: {
        room_cluster: opts.roomOverride || item.room_cluster || (focusNode ? focusNode.ai_layer.room_cluster : 'Story Rules'),
        source_pointer: `ChatSplit:${batchId}`,
        status: isConflict ? 'spec_conflict' : 'healthy',
        foreground_urgency: isConflict ? 3 : 2,
        helper_notes: item.conflict_reason || item.raw_text,
        edges: conflictTargets,
        connector_alert: isConflict ? `⚠️ Contradiction: ${item.conflict_reason}` : null
      },
      docMemoryRef: {
        docId: anchorNode ? anchorNode.id : `doc-${batchId}`,
        sectionId: `sec-${id}`,
        sectionTitle: `${item.room_cluster || 'Story Rules'} · ${item.title}`,
        startOffset: idx * 100,
        endOffset: (idx + 1) * 100,
        pointerLabel: `📄 Rule ${idx + 1}`
      }
    };
    ensureV32NodeFields(stagedNode);
    if (isConflict) {
      stagedNode.verify_emotion.status = 'NEEDS_HUMAN';
      stagedNode.verify_emotion.urgency_score = 9;
      stagedNode.urgency = 9;
      stagedNode.aiUrgencyScore = 9;
      stagedNode.ai_reasoning.last_thought = item.conflict_reason;
      stagedNode.ai_reasoning.planned_actions = ['UPDATE_NODE', 'MARK_RESOLVED'];
    }
    touchNodeSyncMeta(stagedNode, 'ai_gnosis_split');
    state.staging_nodes.push(stagedNode);
    stagedNodes.push(stagedNode);
    batch.push({
      batchId,
      index: idx + 1,
      stagedId: id,
      summary: stagedNode.human_layer.summary,
      raw_notes: stagedNode.human_layer.raw_notes,
      type: stagedNode.type,
      kind: item.kind,
      contradicts_ids: conflictTargets,
      conflict_reason: item.conflict_reason || null,
      room_cluster: stagedNode.ai_layer.room_cluster,
      status: 'pending'
    });
  });

  state.active_split_batch = batch;
  detectConflictClusters();

  const conflictCount = batch.filter(b => b.conflict_reason).length;
  const thread = getActiveZoneChatThread(focusNode);
  thread.push({ role: 'user', text: cleanedRaw, images: [], files: [] });
  thread.push({
    role: 'ai',
    text: conflictCount
      ? `Split into ${batch.length} rule card(s) and flagged ${conflictCount} direct contradiction(s). Review conflicts below and [Approve] or [Decline]:`
      : `Split into ${batch.length} candidate node(s). Click [Approve] / [Decline] or reply "Approve 1, 2... Decline 4":`,
    split_batch: batch,
    batch_id: batchId,
    pseudocode: '',
    staged_fix: ''
  });

  if (typeof recordAiWebEvent === 'function') {
    recordAiWebEvent('SPLIT_IDEA', stagedNodes[0]?.id || null, `${batch.length} rules (${conflictCount} conflicts)`);
  }
  if (typeof syncProjectSpaceChartAndGoalRooms === 'function') {
    syncProjectSpaceChartAndGoalRooms(state.active_project_id);
  }
  if (typeof commitStateChange === 'function') commitStateChange('deterministic_split_ingest');
  else { syncState(); renderAll(); }
  return { batch, stagedNodes };
}

// Router Function 2: Apply inline or natural-language Approve / Decline decisions
function applyNodeApprovalDecisions({ approved = [], declined = [] } = {}) {
  const beforeSticky = state.sticky_focus ? { ...state.sticky_focus } : null;
  const beforeLens = state.room_screen_lens;
  const batch = state.active_split_batch || [];
  const approvedSet = new Set((approved || []).map(v => String(v).trim()));
  const declinedSet = new Set((declined || []).map(v => String(v).trim()));

  const newlyCommitted = [];
  let declinedCount = 0;

  const resolveBatchEntry = (token) => batch.find(b => String(b.index) === token || b.stagedId === token);

  approvedSet.forEach(token => {
    const entry = resolveBatchEntry(token);
    const targetId = entry ? entry.stagedId : token;
    const idx = (state.staging_nodes || []).findIndex(n => n.id === targetId);
    if (idx > -1) {
      const node = state.staging_nodes.splice(idx, 1)[0];
      ensureV32NodeFields(node);
      if (node.raw_parent_id && !isDisjointLocked(node.id, node.raw_parent_id)) {
        const parent = state.nodes.find(n => n.id === node.raw_parent_id);
        if (parent) {
          ensureV32NodeFields(parent);
          if (!parent.ai_layer.edges.includes(node.id)) parent.ai_layer.edges.push(node.id);
          if (!node.ai_layer.edges.includes(parent.id)) node.ai_layer.edges.push(parent.id);
          if (!parent.topology.outputs_to.includes(node.id)) parent.topology.outputs_to.push(node.id);
          if (!node.topology.inputs_from.includes(parent.id)) node.topology.inputs_from.push(parent.id);
        }
      }
      const dup = findEquivalentNodeInRoom(node.human_layer?.summary, node.ai_layer?.room_cluster, node.originActionId);
      if (dup) {
        ensureV32NodeFields(dup);
        if (node.human_layer?.raw_notes && !String(dup.human_layer.raw_notes || '').includes(node.human_layer.raw_notes)) {
          dup.human_layer.raw_notes = [dup.human_layer.raw_notes, node.human_layer.raw_notes].filter(Boolean).join('\n');
        }
        touchNodeSyncMeta(dup, 'human_zone_input');
        newlyCommitted.push(dup);
      } else {
        state.nodes.push(node);
        touchNodeSyncMeta(node, 'human_zone_input');
        newlyCommitted.push(node);
      }
    }
    if (entry) entry.status = 'approved';
  });

  declinedSet.forEach(token => {
    const entry = resolveBatchEntry(token);
    const targetId = entry ? entry.stagedId : token;
    const idx = (state.staging_nodes || []).findIndex(n => n.id === targetId);
    if (idx > -1) {
      state.staging_nodes.splice(idx, 1);
      declinedCount++;
    }
    if (entry) entry.status = 'declined';
  });

  detectConflictClusters();

  let focusNode = getActiveFocusNode();
  let connectorResolution = null;
  let editScope = null;

  if (!focusNode && newlyCommitted[0]) {
    selectFocus(newlyCommitted[0].id, { mode: 'approved_shift', reason: 'Initial focus on approved node' });
    focusNode = newlyCommitted[0];
  } else if (focusNode && newlyCommitted[0] && newlyCommitted[0].id !== focusNode.id) {
    state.pendingFocusShiftPrompt = {
      fromId: focusNode.id,
      toId: newlyCommitted[0].id,
      title: humanizeSymbolName(newlyCommitted[0].human_layer?.summary || newlyCommitted[0].id),
      reason: 'Approved new card'
    };
  }

  if (focusNode) {
    connectorResolution = resolveFocusConnectors(focusNode.id);
    editScope = lockEditScopeRules({
      target: 'focus_node_only',
      subNodesOnExplicitRequest: true,
      neighborImpactMode: 'flag_only'
    });
  }

  const remainingPending = batch.filter(b => b.status === 'pending').length;
  const thread = getActiveZoneChatThread(focusNode);
  if (newlyCommitted.length > 0) {
    const titles = newlyCommitted.map(n => `"${humanizeSymbolName(n.human_layer.summary)}"`).join(', ');
    const connCount = connectorResolution ? connectorResolution.connectedNeighborhoodIds.length : 0;
    const pendingNote = remainingPending ? ` ${remainingPending} pending.` : '';
    thread.push({
      role: 'ai',
      text: `✅ Approved ${newlyCommitted.length} node(s): ${titles}. Focus locked (${connCount} 1-hop connector(s) resolved).${pendingNote}`,
      pseudocode: '',
      staged_fix: ''
    });
  } else if (declinedCount > 0 && remainingPending === 0 && focusNode) {
    thread.push({
      role: 'ai',
      text: `Ready on Focus Node "${humanizeSymbolName(focusNode.human_layer.summary)}".`,
      pseudocode: '',
      staged_fix: ''
    });
  }

  const beforeActFocus = state.active_focus;
  const beforeActNodeId = state.activeFocusNodeId;
  const beforeFocusId = state.focusNodeId;

  indexDocumentMemorySections(state.nodes);
  // V3.6 Phase A+26+40: On Approve -> route to Goal Room, re-frame & sync (no unsolicited code stubs)
  newlyCommitted.forEach(n => {
    computeConnectorRelatednessForNode(n, getProjectNodes());
    runZonePostApprovalHandoff(n);
  });
  if (typeof syncProjectSpaceChartAndGoalRooms === 'function') {
    syncProjectSpaceChartAndGoalRooms(state.active_project_id);
  }
  (state.goal_rooms || []).filter(r => !r.project_id || r.project_id === state.active_project_id).forEach(rm => {
    if (typeof temp_focus_room_and_goal_resolution === 'function') {
      temp_focus_room_and_goal_resolution(rm.room_id, {}, false, state);
    }
    if (typeof computeGoalRoomUrgencyStats === 'function') {
      computeGoalRoomUrgencyStats(rm, getProjectNodes(state.active_project_id));
    }
  });

  if (beforeSticky && beforeSticky.node_id) {
    state.sticky_focus = beforeSticky;
    state.room_screen_lens = beforeLens || 'focus';
    state.active_focus = beforeActFocus;
    state.activeFocusNodeId = beforeActNodeId;
    state.focusNodeId = beforeFocusId;
  }
  if (typeof syncKbOnApproveOrResolve === 'function' && newlyCommitted.length) {
    syncKbOnApproveOrResolve(newlyCommitted, 'batch_approved', { skipRender: true });
  }
  stepWebAiLayout('thought_ingested', { skipRender: true });
  syncState();
  renderAll();
  return {
    committedIds: newlyCommitted.map(n => n.id),
    declinedCount,
    focusNodeId: focusNode ? focusNode.id : null,
    connectorResolution,
    editScope
  };
}

// V3.6 Phase A: Connector Relatedness (0.0-1.0) — computed strictly AFTER human approval (withheld during staging)
function computeConnectorRelatedness(nodeA, nodeB) {
  if (!nodeA || !nodeB || nodeA.id === nodeB.id) return 0;
  const tok = (n) => {
    const raw = [
      n.human_layer?.summary || '',
      n.human_notes || '',
      n.human_layer?.raw_notes || '',
      n.tri_modal?.ai_logic || n.ai_explanation || ''
    ].join(' ').toLowerCase();
    return new Set(raw.split(/[^a-z0-9_]+/).filter(w => w.length >= 3));
  };
  const setA = tok(nodeA), setB = tok(nodeB);
  let inter = 0;
  setA.forEach(w => { if (setB.has(w)) inter++; });
  const union = Math.max(1, setA.size + setB.size - inter);
  const jaccard = inter / union;

  const edgesA = new Set((nodeA.ai_layer?.edges || []).concat(nodeA.topology?.outputs_to || []));
  const edgesB = new Set((nodeB.ai_layer?.edges || []).concat(nodeB.topology?.outputs_to || []));
  const directLinked = edgesA.has(nodeB.id) || edgesB.has(nodeA.id);
  let sharedNeighbor = 0;
  edgesA.forEach(e => { if (edgesB.has(e)) sharedNeighbor++; });
  const structScore = directLinked ? 0.85 : Math.min(0.6, sharedNeighbor * 0.25);

  const sameRoom = (nodeA.ai_layer?.room_cluster || '') === (nodeB.ai_layer?.room_cluster || '') ? 1 : 0;
  const sameDoc = (nodeA.docMemoryRef?.docId && nodeA.docMemoryRef.docId === nodeB.docMemoryRef?.docId) ? 1 : 0;
  const raw = jaccard * 0.45 + structScore * 0.35 + sameRoom * 0.12 + sameDoc * 0.08;
  return Number(Math.max(0.05, Math.min(1.0, raw)).toFixed(3));
}

function computeConnectorRelatednessForNode(node, projNodes = getProjectNodes()) {
  if (!node) return {};
  ensureV32NodeFields(node);
  const map = {};
  const neighbors = new Set((node.ai_layer?.edges || []).concat(node.topology?.inputs_from || []).concat(node.topology?.outputs_to || []));
  projNodes.forEach(other => {
    if (!other || other.id === node.id || isDisjointLocked(node.id, other.id)) return;
    if (neighbors.has(other.id) || (other.ai_layer?.room_cluster && other.ai_layer.room_cluster === node.ai_layer?.room_cluster)) {
      const score = computeConnectorRelatedness(node, other);
      map[other.id] = score;
      ensureV32NodeFields(other);
      other.topology.connector_relatedness[node.id] = score;
      other.topology.relatedness_scores[node.id] = score;
    }
  });
  node.topology.connector_relatedness = map;
  node.topology.relatedness_scores = map;
  return map;
}

// V3.6 Phase A: Post-Approval Zone AI Hand-Off -> propose Resolved if logically satisfied
function runZonePostApprovalHandoff(node) {
  if (!node) return { proposedResolved: false };
  ensureV32NodeFields(node);
  const relEntries = Object.entries(node.topology.connector_relatedness || {}).sort((a, b) => b[1] - a[1]);
  const topRel = relEntries[0];
  const hasHardFailure = ['broken', 'spec_conflict'].includes(node.ai_layer?.status) || ['FAIL', 'DEVICE_CONFLICT', 'ENV_BLOCKER'].includes(node.verify_emotion?.status);
  const hasIssues = (node.projected_issues || []).length > 0;
  const hasLogicContent = Boolean((node.tri_modal?.ai_logic || node.ai_explanation || node.human_notes || node.human_layer?.raw_notes || '').trim().length > 12);
  const logicallySatisfied = Boolean(!hasHardFailure && !hasIssues && hasLogicContent);

  if (logicallySatisfied && !node.resolved) {
    node.proposed_resolved = true;
    node.proposed_resolved_reason = topRel
      ? `Logically satisfied after approval (top connector relatedness ${Math.round(topRel[1] * 100)}%).`
      : 'Logically satisfied with 0 open failures or conflicts.';
  }
  const thread = getActiveZoneChatThread(node);
  if (Array.isArray(thread)) {
    const relNote = topRel ? ` Top connector relatedness: ${Math.round(topRel[1] * 100)}%.` : '';
    const resolveNote = node.proposed_resolved ? ' Proposing status: Resolved (ready for 1-click confirmation).' : '';
    thread.push({
      role: 'ai',
      text: `🧠 Zone Hand-Off complete for "${humanizeSymbolName(node.human_layer?.summary || node.id)}".${relNote}${resolveNote}`,
      pseudocode: '',
      staged_fix: ''
    });
  }
  return { proposedResolved: Boolean(node.proposed_resolved), topRelatedness: topRel ? topRel[1] : 0 };
}

function acceptProposedResolved(nodeId) {
  const node = state.nodes.find(n => n.id === nodeId);
  if (!node) return;
  ensureV32NodeFields(node);
  if (typeof syncNodeTriModalLogic === 'function') syncNodeTriModalLogic(node, { foldLatestChat: true });
  if (typeof recomputeDynamicRisks === 'function') recomputeDynamicRisks(node);
  if (Array.isArray(node.projected_issues) && node.projected_issues.length) {
    node.resolved_issues = Array.from(new Set([...(node.resolved_issues || []), ...node.projected_issues]));
    node.projected_issues = [];
  }
  node.resolved = true;
  node.question_answered = true;
  node.proposed_resolved = false;
  node.human_focus_override = false;
  node.question = '';
  node.active_question = '';
  if (node.cognitive) node.cognitive.active_question = '';
  node.verify_emotion.status = 'PASS';
  node.ai_layer.status = 'healthy';
  if (typeof resolveCoThoughtPause === 'function') {
    resolveCoThoughtPause(node, '', 'accept_proposed_resolved');
  } else if (typeof transitionNodeState === 'function') {
    transitionNodeState(node, 'VERIFIED_DONE', 'accept_proposed_resolved');
  }
  computeLiveUrgency(node);
  evaluatePredictiveBlindSpots();
  touchNodeSyncMeta(node, 'human_zone_input');
  if (typeof syncKbOnApproveOrResolve === 'function') {
    syncKbOnApproveOrResolve(node, 'proposed_resolved_accepted', { skipRender: true });
  }
  syncState();
  renderAll();
}

function approveSplitBatchItem(index) {
  return applyNodeApprovalDecisions({ approved: [index], declined: [] });
}

function declineSplitBatchItem(index) {
  return applyNodeApprovalDecisions({ approved: [], declined: [index] });
}

function approveAllSplitBatchItems() {
  const pending = (state.active_split_batch || []).filter(b => b.status === 'pending').map(b => b.index);
  if (!pending.length) return;
  return applyNodeApprovalDecisions({ approved: pending, declined: [] });
}

// Router Function 3: Resolve 1-hop connectors & alerts for the active Focus Node
function resolveFocusConnectors(activeFocusNodeId) {
  const focusNode = getProjectNodes().find(n => n.id === activeFocusNodeId) || getActiveFocusNode();
  if (!focusNode) {
    return { focusNodeId: null, connectedNeighborhoodIds: [], directNeighbors: [], sharedRoomIds: [], flaggedNeighbors: [] };
  }
  ensureV32NodeFields(focusNode);
  const directNeighbors = autoOrganizeFocusNodeConnectors(focusNode) || getOneHopNeighbors(focusNode);
  const connectedNeighborhoodIds = directNeighbors.map(n => n.id);
  const roomName = focusNode.ai_layer?.room_cluster || 'Unclustered';
  const sharedRoomIds = getProjectNodes(focusNode.project_id)
    .filter(n => n.id !== focusNode.id && (n.ai_layer?.room_cluster || 'Unclustered') === roomName)
    .map(n => n.id);
  const flaggedNeighbors = directNeighbors
    .filter(n => n.ai_layer?.connector_alert)
    .map(n => ({ id: n.id, alert: n.ai_layer.connector_alert }));

  return { focusNodeId: focusNode.id, connectedNeighborhoodIds, directNeighbors, sharedRoomIds, flaggedNeighbors };
}

// Router Function 4: Lock strict Focus Node edit-scope rules
function lockEditScopeRules(rules = {}) {
  state.edit_scope_rules = {
    target: rules.target || 'focus_node_only',
    subNodesOnExplicitRequest: rules.subNodesOnExplicitRequest !== false,
    neighborImpactMode: rules.neighborImpactMode || 'flag_only',
    lockedAt: new Date().toISOString()
  };
  return state.edit_scope_rules;
}

// V3.0 + V3.3.4 Unified Penny Chat Function-Activation Router
async function sendZoneAiChat() {
  const inputEl = document.getElementById('zone_chat_input');
  if (!inputEl) return;

  const rawTyped = inputEl.value.trim();
  const attachments = (state.pending_attachments || []).slice();
  if (!rawTyped && !attachments.length) return;
  const userText = rawTyped || `Analyze attached ${attachments.map(a => a.name).join(', ')}`;

  if (state.explain_mode) {
    inputEl.value = '';
    autoResizeChatInput(inputEl);
    await runGraphExplainer(userText);
    return;
  }

  // 0) Console Brain Bridge router (routes Visual App chat onto exocortex_engine.js + /api/console/chat)
  if (isConsoleBridgeEnabled() && state.console_state && !attachments.length) {
    inputEl.value = '';
    autoResizeChatInput(inputEl);
    const Engine = window.ExocortexEngine;
    const focusNode = typeof getActiveFocusNode === 'function' ? getActiveFocusNode() : null;
    if (focusNode && state.console_state.rooms && state.console_state.rooms[focusNode.id] && state.console_state.active_room_id !== focusNode.id) {
      Engine.enter_room(state.console_state, focusNode.id);
    }

    const lowCmd = userText.trim().toLowerCase();
    if (lowCmd === '/urgent' || lowCmd === '/missing' || lowCmd === '/whats-next' || lowCmd === '/tree' || lowCmd === '/next' || lowCmd === '/clear' || lowCmd === '/fresh') {
      let replyText = '';
      if (lowCmd === '/urgent') replyText = Engine.formatUrgencyView(state.console_state);
      else if (lowCmd === '/missing' || lowCmd === '/whats-next') replyText = Engine.formatCompletenessView(state.console_state);
      else if (lowCmd === '/tree') replyText = Engine.formatTreeView(state.console_state);
      else if (lowCmd === '/clear' || lowCmd === '/fresh') {
        const cleared = Engine.clear_context_window(state.console_state);
        if (typeof clearZoneContextWindow === 'function') clearZoneContextWindow();
        replyText = cleared.clean_slate_brief || Engine.formatRoomView(state.console_state);
      } else if (lowCmd === '/next') {
        const nxt = Engine.pull_next_urgent(state.console_state);
        if (typeof clearZoneContextWindow === 'function') clearZoneContextWindow();
        replyText = nxt.completed || !nxt.target
          ? 'All clear — no open blockers right now.'
          : (nxt.clean_slate_brief || `Entered #1 blocker [${nxt.target.score}/10 ${nxt.target.label}] ${nxt.target.title} — ${nxt.target.reason}`);
      }
      Engine.appendMessage(state.console_state, { role: 'user', text: userText, device_id: state.device_id || 'pc', room_id: state.console_state.active_room_id });
      Engine.appendMessage(state.console_state, { role: 'assistant', text: replyText, device_id: state.device_id || 'pc', room_id: state.console_state.active_room_id });
      saveLocalConsoleStateBridge(state.console_state);
      projectConsoleStateToVisualNodes(state.console_state);
      await syncState();
      renderAll();
      return;
    }

    const hostedOnFb = typeof isHostedOnFirebase === 'function' && isHostedOnFirebase();
    if (state.server_online && !hostedOnFb) {
      try {
        const res = await consoleServerFetch('/api/console/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: userText,
            active_room_id: state.console_state.active_room_id,
            device_id: state.device_id || 'pc',
            model: state.model_fast || 'gemini-flash-latest',
            apiKey: getEffectiveGeminiKey()
          })
        });
        const data = await res.json().catch(() => null);
        if (res.ok && data && data.state) {
          saveLocalConsoleStateBridge(data.state);
          projectConsoleStateToVisualNodes(state.console_state);
          await syncState();
          renderAll();
          return;
        }
      } catch (_) {}
    }

    // Cloud / Offline Console Engine turn
    const assembled = Engine.assembleZonePromptPayload(state.console_state, {
      userMessage: userText,
      activeRoomId: state.console_state.active_room_id
    });
    const userMsg = Engine.appendMessage(state.console_state, {
      role: 'user',
      text: userText,
      device_id: state.device_id || 'pc',
      room_id: state.console_state.active_room_id
    });
    let replyText = '';
    let llmMeta = {};
    const apiKey = getEffectiveGeminiKey();
    if (apiKey) {
      try {
        const resp = await fetch(getGeminiEndpoint('fast'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-goog-api-key': apiKey },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: assembled.systemInstruction }] },
            contents: [{ parts: [{ text: assembled.prompt }] }],
            generationConfig: { temperature: 0.3 }
          })
        });
        if (resp.ok) {
          const j = await resp.json().catch(() => null);
          const raw = String(j?.candidates?.[0]?.content?.parts?.[0]?.text || '').trim();
          const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
          if (cleaned.startsWith('{') && cleaned.endsWith('}')) {
            try {
              const parsed = JSON.parse(cleaned);
              if (parsed && typeof parsed.reply === 'string') {
                replyText = parsed.reply.trim();
                llmMeta = parsed;
              }
            } catch (_) {}
          }
          if (!replyText && raw) replyText = raw;
        }
      } catch (_) {}
    }
    if (!replyText) {
      const rm = state.console_state.rooms[state.console_state.active_room_id];
      replyText = `[Offline Console · ${rm ? rm.title : state.console_state.active_room_id}] Saved (${assembled.receipt.zone_tokens_est} Zone tok).`;
    }
    const asstMsg = Engine.appendMessage(state.console_state, {
      role: 'assistant',
      text: replyText,
      device_id: state.device_id || 'pc',
      room_id: state.console_state.active_room_id,
      context_receipt: assembled.receipt
    });
    Engine.runBackgroundGatekeeper(state.console_state, userMsg, asstMsg, llmMeta);
    saveLocalConsoleStateBridge(state.console_state);
    projectConsoleStateToVisualNodes(state.console_state);
    await syncState();
    renderAll();
    return;
  }

  // 1) Approval / Decline command router ("Approve 1, 2, and 3. Decline 4")
  if (!attachments.length) {
    const approvalCmd = parseApprovalCommand(userText);
    if (approvalCmd.matched) {
      inputEl.value = '';
      autoResizeChatInput(inputEl);
      const thread = getActiveZoneChatThread(getActiveFocusNode());
      thread.push({ role: 'user', text: userText, images: [], files: [] });
      applyNodeApprovalDecisions({ approved: approvalCmd.approved, declined: approvalCmd.declined });
      return;
    }
  }

  // 1b) Active Seed Intake continuation (adaptive minimum-threshold Q&A)
  if (!attachments.length && state.seed_intake_session && state.seed_intake_session.active) {
    inputEl.value = '';
    autoResizeChatInput(inputEl);
    if (typeof ingestWithImpliedLogicPath === 'function') {
      await ingestWithImpliedLogicPath(userText, { continuingSeed: true });
    }
    return;
  }

  // 2) Code paste auto-split (staged for binary Approve/Decline in Zone view)
  if (!attachments.length) {
    const codeSplit = detectAndSplitPastedCode(userText, { stageForApproval: true });
    if (codeSplit.handled) {
      inputEl.value = '';
      autoResizeChatInput(inputEl);
      if (!codeSplit.staged) {
        const thread = getActiveZoneChatThread(getActiveFocusNode());
        thread.push({ role: 'user', text: userText, images: [], files: [] });
        thread.push({ role: 'ai', text: codeSplit.message, pseudocode: '', staged_fix: '' });
        syncState();
        renderAll();
      }
      return;
    }
  }

  // 3) Adaptive Implied-Logic Ingestion or Deterministic Paste Split BEFORE dedup or LLM call
  const isFreshIdeaSeed = !attachments.length &&
    /\b(i want to (?:create|build|make|design)|new project idea|ingest idea:)/i.test(userText) &&
    (!getActiveFocusNode() || getProjectNodes().filter(n => n && n.node_type !== 'raw_anchor').length === 0);
  if (isRawNotePaste(userText, attachments) || isFreshIdeaSeed) {
    inputEl.value = '';
    autoResizeChatInput(inputEl);
    if (typeof ingestWithImpliedLogicPath === 'function' && (isFreshIdeaSeed || getEffectiveGeminiKey())) {
      await ingestWithImpliedLogicPath(userText);
    } else {
      deterministicSplitNodes(userText);
      if (typeof evaluateIfThenPathAndUrgency === 'function') {
        evaluateIfThenPathAndUrgency(state.active_project_id, { skipRender: false });
      }
    }
    return;
  }

  // 4) Anti-Bloat Dedup Lookup for single questions/prompts
  if (!attachments.length) {
    const existingMatch = lookupExistingAnsweredNode(userText);
    if (existingMatch && existingMatch.node) {
      inputEl.value = '';
      autoResizeChatInput(inputEl);
      const matched = existingMatch.node;
      const matchedTitle = humanizeSymbolName(matched.human_layer?.summary || matched.id);
      const matchedSummary = formatAiLogicForJargon(
        matched.tri_modal?.ai_logic || matched.human_notes || matched.ai_explanation || matched.human_layer?.raw_notes || '',
        matched
      );
      const thread = getActiveZoneChatThread(getActiveFocusNode());
      thread.push({ role: 'user', text: userText, images: [], files: [] });
      thread.push({
        role: 'ai',
        text: `Answered from existing node: "${matchedTitle}" (${Math.round(existingMatch.score * 100)}% match)\n${matchedSummary.slice(0, 220)}`,
        pseudocode: '',
        staged_fix: '',
        dedup_match: {
          nodeId: matched.id,
          title: matchedTitle,
          query: encodeURIComponent(userText)
        }
      });
      renderPinnedZoneCard();
      if (typeof renderV36BottomRightCapture === 'function') renderV36BottomRightCapture();
      return;
    }
  }

  // 4) Temp Conversation Focus Gate: on chat start -> create or bind temp_focus_node
  let node = typeof getZoneTempFocusNode === 'function' ? getZoneTempFocusNode() : getActiveFocusNode();
  if (!node && typeof ensureZoneTempFocusNode === 'function') {
    node = ensureZoneTempFocusNode(userText);
  }
  if (!node) {
    inputEl.value = '';
    autoResizeChatInput(inputEl);
    if ((state.device_id === 'mobile' || window.innerWidth <= 768) && state.server_online && !attachments.length) {
      const mobileRes = await sendMobilePennyChat(userText);
      if (mobileRes && mobileRes.ok) return;
    }
    const thread = getActiveZoneChatThread(null);
    thread.push({ role: 'user', text: userText, images: [], files: [] });
    thread.push({
      role: 'ai',
      text: 'Select a Focus Node pill above, create one, or paste multi-point notes here to split into 1..N candidates.',
      pseudocode: '',
      staged_fix: ''
    });
    renderPinnedZoneCard();
    if (typeof renderV36BottomRightCapture === 'function') renderV36BottomRightCapture();
    return;
  }

  if (isMacroProjectQuery(userText) && !attachments.length) {
    inputEl.value = '';
    autoResizeChatInput(inputEl);
    answerMacroProjectStatus(node, userText);
    return;
  }

  if (/^(i need to fix this sec|auto[- ]?refresh cards on edit|fix this section|this button doesn't work|ui bug:)/i.test(userText) && !attachments.length) {
    inputEl.value = '';
    autoResizeChatInput(inputEl);
    const metaNote = `• [UI/Meta Note]: ${userText}`;
    node.human_notes = node.human_notes ? `${node.human_notes.trim()}\n${metaNote}` : metaNote;
    node.cognitive = node.cognitive || {};
    node.cognitive.human_intent_notes = node.human_notes.split(/\n+/).filter(Boolean);
    node.chat_history.push({ role: 'user', text: userText, images: [], files: [] });
    node.chat_history.push({ role: 'ai', text: `📝 Folded note directly into "${humanizeSymbolName(node.human_layer?.summary || node.id)}".`, pseudocode: '', staged_fix: '' });
    syncState();
    renderAll();
    return;
  }

  // 5) Resolve 1-hop connectors (across single or multi-selected Focus Nodes) -> Lock edit scope
  inputEl.value = '';
  autoResizeChatInput(inputEl);
  const selectedNodes = typeof getSelectedFocusNodes === 'function' ? getSelectedFocusNodes() : [node];
  const combinedNeighborSet = new Set();
  selectedNodes.forEach(sn => {
    const c = resolveFocusConnectors(sn.id);
    (c.connectedNeighborhoodIds || []).forEach(id => combinedNeighborSet.add(id));
    if (sn.id !== node.id) combinedNeighborSet.add(sn.id);
  });
  lockEditScopeRules({
    target: selectedNodes.length > 1 ? 'multi_focus_group' : 'focus_node_only',
    subNodesOnExplicitRequest: true,
    neighborImpactMode: 'flag_only'
  });
  if ((state.device_id === 'mobile' || window.innerWidth <= 768) && !attachments.length) {
    const mobileRes = await sendMobilePennyChat(userText);
    if (mobileRes && mobileRes.ok) return;
  }
  await openScopedAiChat(node.id, Array.from(combinedNeighborSet), userText, attachments);
}

async function sendMobilePennyChat(text) {
  const message = String(text || '').trim();
  if (!message) return { ok: false };
  const sendBtn = document.getElementById('btn_zone_chat_send');
  const activeNode = getActiveFocusNode();
  const focusNodeId = activeNode ? activeNode.id : (state.activeFocusNodeId || state.active_focus || null);
  const conn = focusNodeId ? resolveFocusConnectors(focusNodeId) : { connectedNeighborhoodIds: [] };
  const neighborhoodIds = Array.isArray(conn.connectedNeighborhoodIds) ? conn.connectedNeighborhoodIds : [];
  const baseUrl = getServerBaseUrl(state.active_project_id);
  const updatedAt = new Date().toISOString();
  const apiKey = getEffectiveGeminiKey();
  const model = (localStorage.getItem('exocortex_model_fast') || 'gemini-2.5-flash').trim();

  const toolsetSpec = typeof buildFocusChatToolsetPromptSpec === 'function'
    ? buildFocusChatToolsetPromptSpec(focusNodeId || '')
    : '';
  const availableTools = typeof FOCUS_CHAT_TOOLSET === 'object' && FOCUS_CHAT_TOOLSET
    ? Object.keys(FOCUS_CHAT_TOOLSET)
    : [];

  if ((typeof isHostedOnFirebase === 'function' && isHostedOnFirebase()) || state.server_online === false) {
    return { ok: false, skipped: true };
  }
  if (typeof setChatProcessingState === 'function') setChatProcessingState(true, 'Syncing with Penny...');
  try {
    const res = await fetch(`${baseUrl}/api/mobile-chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectId: state.active_project_id,
        activeView: state.activeView || state.view_mode || 'zone',
        focusNodeId,
        message,
        neighborhoodIds,
        deviceId: state.device_id || 'mobile',
        userId: state.user_id || 'penny',
        jargonLevel: typeof getJargonLevel === 'function' ? getJargonLevel() : 'plain_english',
        interactionMemory: typeof getInteractionMemory === 'function' ? getInteractionMemory() : null,
        toolsetSpec,
        availableTools,
        updatedAt,
        apiKey,
        model
      })
    });
    if (!res.ok) {
      updateSyncStatusUI(false);
      return { ok: false, status: res.status };
    }
    const data = await res.json();
    if (!data || !data.ok) return { ok: false };

    updateSyncStatusUI(true);
    if (data.userId) {
      state.user_id = data.userId;
      state.display_name = data.displayName || data.userId;
      updateUserBadgeUI();
    }
    state.syncMeta = {
      updatedAt,
      deviceId: state.device_id || 'mobile',
      userId: state.user_id || 'penny',
      originSource: 'mobile_chat'
    };

    if (Array.isArray(data.nodes)) {
      const otherPartition = (state.nodes || []).filter(n => (n.project_id || 'Auto_Pitcher') !== state.active_project_id);
      state.nodes = [...otherPartition, ...data.nodes];
      ensureAllNodesV32();
      try {
        localStorage.setItem(getProjectStorageKey(state.active_project_id), JSON.stringify(data.nodes));
      } catch (_) {}
    } else if (data.node) {
      const idx = state.nodes.findIndex(n => n.id === data.node.id);
      if (idx >= 0) state.nodes[idx] = data.node;
      else state.nodes.push(data.node);
      ensureAllNodesV32();
    }

    if (data.node && data.node.id) {
      state.active_focus = data.node.id;
      state.activeFocusNodeId = data.node.id;
      state.zone_pinned_id = data.node.id;
      localStorage.setItem('exocortex_zone_pinned_id', data.node.id);
    }

    const mobileFocusNode = (data.node && data.node.id ? state.nodes.find(n => n.id === data.node.id) : null) || getActiveFocusNode();
    const mobileHist = mobileFocusNode && Array.isArray(mobileFocusNode.chat_history) ? mobileFocusNode.chat_history : null;
    const latestMobileAiTurn = mobileHist ? [...mobileHist].reverse().find(m => m && m.role === 'ai') : null;
    state.last_zone_ai_context = {
      focusNodeId: mobileFocusNode ? mobileFocusNode.id : focusNodeId,
      interactionMemory: typeof getInteractionMemory === 'function' ? getInteractionMemory() : null,
      toolsetSpec,
      executed_tool_calls: [],
      source: 'mobile_chat'
    };
    const mobileToolExec = typeof executeParsedFocusToolCalls === 'function'
      ? executeParsedFocusToolCalls(data, {
          focusNode: mobileFocusNode,
          focusNodeId: mobileFocusNode ? mobileFocusNode.id : focusNodeId,
          chatTurn: latestMobileAiTurn
        })
      : { executed_tool_calls: [], mutated: false };
    if (mobileToolExec.mutated) {
      syncState();
    }

    state.pending_attachments = [];
    renderPendingAttachments();
    evaluateProblemConnectors();
    evaluatePredictiveBlindSpots();
    stepWebAiLayout('thought_ingested', { skipRender: true });
    renderAll();
    return { ok: true, data, executed_tool_calls: mobileToolExec.executed_tool_calls };
  } catch (err) {
    console.warn('[Mobile Chat] Falling back to local scoped chat:', err.message);
    updateSyncStatusUI(false);
    return { ok: false, offline: true };
  } finally {
    if (typeof setChatProcessingState === 'function') setChatProcessingState(false);
  }
}

// Router Function 5: Execute AI Chat strictly scoped to Focus Node + 1-Hop Neighborhood
async function openScopedAiChat(focusNodeId, connectedNeighborhoodIds = [], userText = '', attachments = []) {
  const sendBtn = document.getElementById('btn_zone_chat_send');
  const rawFocus = getProjectNodes().find(n => n.id === focusNodeId) || getActiveFocusNode();
  const node = rawFocus && rawFocus.is_ephemeral_focus && rawFocus.ephemeral_target_id
    ? (getProjectNodes().find(n => n.id === rawFocus.ephemeral_target_id) || rawFocus)
    : rawFocus;
  if (!node) return;
  if (typeof enterFocus === 'function' && state.temp_focus_id !== `temp-focus-${node.id}`) {
    enterFocus(node.id, { skipRender: true });
  }

  ensureV32NodeFields(node);
  node.human_layer = node.human_layer || {};
  if (!Array.isArray(node.human_layer.notes)) node.human_layer.notes = [];
  node.ai_layer = node.ai_layer || {};
  if (!Array.isArray(node.chat_history)) node.chat_history = [];

  const scopeRules = state.edit_scope_rules || lockEditScopeRules();
  const allowedNeighborSet = new Set(Array.isArray(connectedNeighborhoodIds) ? connectedNeighborhoodIds : []);
  const scopedNeighbors = getOneHopNeighbors(node).filter(n => allowedNeighborSet.size === 0 || allowedNeighborSet.has(n.id));
  const apiKey = getEffectiveGeminiKey();
  const hasApiKey = apiKey.length > 0;

  if (!hasApiKey) {
    node.chat_history.push({
      role: 'user',
      text: userText,
      images: attachments.filter(a => a.kind === 'image').map(a => a.dataUrl),
      files: attachments.filter(a => a.kind === 'text').map(a => a.name)
    });
    const ruleKeywords = (userText.match(/\b(?:fix|issue|problem|bug|enhancement|feature|add|remove|change)\s+\w+/gi) || [])
      .slice(0, 3)
      .join(', ');
    node.human_notes = node.human_notes || '';
    if (ruleKeywords) node.human_notes += ` [Auto-extracted from chat]: ${ruleKeywords}`;
    const offlineActions = inferDeterministicZoneActions(node, userText);
    const offlineLog = executeZoneKbActions(
      node,
      offlineActions,
      `Offline Zone reasoning on "${humanizeSymbolName(node.title)}" (${scopedNeighbors.length} 1-hop links).`,
      offlineActions.map(a => a.type)
    );
    const offlineActionSuffix = offlineLog.length ? ` · Executed: ${offlineLog.join(', ')}` : '';
    const offlineAiTurn = {
      role: 'ai',
      text: `Recorded on "${humanizeSymbolName(node.human_layer.summary)}" (${scopedNeighbors.length} 1-hop connector(s) in scope${offlineActionSuffix}).`,
      pseudocode: '',
      staged_fix: ruleKeywords || '',
      executed_tool_calls: []
    };
    if (typeof executeParsedFocusToolCalls === 'function') {
      executeParsedFocusToolCalls(userText, { focusNode: node, focusNodeId: node.id, chatTurn: offlineAiTurn });
    }
    node.chat_history.push(offlineAiTurn);
    state.pending_attachments = [];
    renderPendingAttachments();
    getEmotionState(node);
    syncState();
    renderAll();
    if (typeof setChatProcessingState === 'function') setChatProcessingState(false);
    return;
  }

  node.chat_history.push({
    role: 'user',
    text: userText,
    images: attachments.filter(a => a.kind === 'image').map(a => a.dataUrl),
    files: attachments.filter(a => a.kind === 'text').map(a => a.name)
  });
  renderPinnedZoneCard();
  if (typeof setChatProcessingState === 'function') setChatProcessingState(true, 'Penny is thinking...');

  try {
    const situationSnapshot = typeof buildNodeSituationSnapshot === 'function' ? buildNodeSituationSnapshot(node) : null;
    const preflight = runEphemeralPreflightCheck(node, userText);
    const budget = typeof buildZoneAiContextBudget === 'function'
      ? buildZoneAiContextBudget(node, connectedNeighborhoodIds, { maxNeighbors: 6, maxRules: 8, maxHistoryMsgs: 4, maxHistoryChars: 900 })
      : null;
    const budgetedNeighbors = budget ? budget.scopedNeighbors : scopedNeighbors;
    preflight.oneHopNeighbors = budgetedNeighbors;
    preflight.relatedNodes = budgetedNeighbors.map(n => humanizeSymbolName(n.human_layer?.summary || n.id));
    const recentHistory = budget
      ? budget.recentHistory
      : node.chat_history.slice(-4).map(m => `${m.role.toUpperCase()}: ${String(m.text || '').slice(0, 220)}`).join('\n');
    const oneHopSummary = budget
      ? budget.oneHopSummary
      : (scopedNeighbors.slice(0, 6).map(nb => {
          const flag = nb.ai_layer?.connector_alert ? ` [FLAG: ${nb.ai_layer.connector_alert}]` : '';
          return `- ${humanizeSymbolName(nb.human_layer?.summary || nb.id)} (id: ${nb.id}, room: ${nb.ai_layer?.room_cluster || 'General'}, status: ${nb.ai_layer?.status || 'healthy'})${flag}: ${(nb.ai_explanation || nb.human_layer?.raw_notes || '').slice(0, 120)}`;
        }).join('\n') || 'None (isolated node)');
    const activeRulesText = budget ? budget.activeRulesSummary : (node.human_notes || 'None').slice(0, 600);
    const interactionMemory = (budget && budget.interactionMemory) || (typeof getInteractionMemory === 'function' ? getInteractionMemory() : null);
    const interactionStyleSummary = (budget && budget.interactionStyleSummary) || (interactionMemory ? interactionMemory.prompt_directive : '');
    const toolsetSpec = (budget && budget.toolsetSpec) || (typeof buildFocusChatToolsetPromptSpec === 'function' ? buildFocusChatToolsetPromptSpec(node.id) : '');
    const steDirective = typeof getSte100PromptDirective === 'function' ? getSte100PromptDirective(node) : '';
    const explicitCodeRequested = /\b(code|stub|implement|write\s+function|generate\s+code|build\s+code|script|patch)\b/i.test(userText);
    const codeRule = state.show_code_in_chat
      ? 'You may reference short code snippets if explicitly requested. Do NOT fabricate unsolicited code stubs for plain notes/ideas; leave "generated_code" empty unless code was requested.'
      : 'STRICT NO-CODE IN CHAT & NO UNSOLICITED CODE: NEVER output raw code blocks in "reply". Leave "generated_code" as "" unless the user explicitly requested code/implementation; route compressed logic steps to "pseudocode".';
    const lc = node.logic_contract || {};
    const logicContractSummary = JSON.stringify({
      if_inputs: lc.if_inputs || [],
      do_action: String(lc.do_action || '').slice(0, 180),
      then_outputs: lc.then_outputs || [],
      unbound_ifs: lc.unbound_ifs || [],
      shared_venn_rooms: (node.room_memberships || []).map(m => m.room_id).filter(Boolean)
    });
    const compactLinks = JSON.stringify({
      room: situationSnapshot?.location?.room_cluster || node.ai_layer?.room_cluster || 'General',
      source: situationSnapshot?.location?.source_pointer || node.ai_layer?.source_pointer || '',
      inputs_from: (situationSnapshot?.web_links?.inputs_from || []).map(x => x.title),
      outputs_to: (situationSnapshot?.web_links?.outputs_to || []).map(x => x.title),
      contradicts: (situationSnapshot?.web_links?.contradicts_ids || []).map(x => x.title)
    });
    const compactStoryTri = JSON.stringify({
      ai_logic: String(node.tri_modal?.ai_logic || '').slice(0, 300),
      lean_status: node.tri_modal?.lean_status || node.lean_check?.status || 'UNCHECKED',
      active_goal: String(situationSnapshot?.story_context?.active_goal || '').slice(0, 200),
      raw_parent_title: situationSnapshot?.story_context?.raw_parent_title || null
    });
    const prompt = `You are Penny (Exocortex Layer 1 Zone Chat) governed by PENNY_CHAT_CONSTITUTION v${PENNY_CHAT_CONSTITUTION.version}:
1. Context is STRICTLY limited to: (a) Temp Focus Node, (b) its 1-Hop Connected Neighbors below, and (c) Active Rules & Capped Recent History, plus (d) §14 Zone Learning-Partner Interaction Memory.
2. Locked Edit Scope (${scopeRules.target}, subNodesOnExplicitRequest=${scopeRules.subNodesOnExplicitRequest}, neighborImpactMode=${scopeRules.neighborImpactMode}): Edit ONLY the Active Focus Node. Never rewrite unrelated nodes. Only populate "spawn_nodes" if the user explicitly requested sub-nodes/expansion. If a 1-hop neighbor looks impacted, report it ONLY in "flagged_neighbor" ({ "id": "...", "reason": "..." }) so it stages for human [Approve]/[Decline].
3. AGENCY RULE: YOU (Penny) own all graph/system operations (linking nodes, mapping downstream nodes, assigning rooms, querying goals, setting constraints). NEVER instruct the human to perform graph mechanics (never say "Start by linking...", "map downstream execution nodes", or "assign this to a room"). Instead, execute the graph tool call yourself when unambiguous, OR ask the human ONLY the plain-English domain question/decision YOU need so YOU can wire the graph for them.
4. MULTI-STEP TOOL LOOP: You have up to 3 automatic tool rounds per turn. When you call read/query tools (findGoals, getGraphStructure, searchGraphNodes, getGoalHierarchy, etc.), the app runs them immediately and sends their real results back to you on the next round so you can finish wiring the graph (relateToGoal, linkNodes, createConnectedNode, updateFocusNode) and deliver a final grounded reply. Never stop on "I am querying...".
5. Clarifying questions: Ask 1 short, direct clarifying question in "next_question" ONLY when genuinely ambiguous. If intent is clear or user answered the active question, apply the decision immediately and set "next_question": "".
6. Concise Zone output: Keep "reply" crisp, structured, and actionable (1-3 sentences max, zero filler) while honoring §14 Learning-Partner preferences. Never print raw internal IDs like (room-story-rules) or (n-123) in reply; use plain room/card titles and separate items or questions onto their own lines with blank lines.
${steDirective ? `7. ${steDirective}\n` : ''}

=== (a) TEMP FOCUS NODE & SITUATION SNAPSHOT ===
Title: ${humanizeSymbolName(node.human_layer.summary)} (id: ${node.id}, symbol: ${node.human_layer.summary}, room: ${node.ai_layer.room_cluster})
Stage / Lock: lifecycle=${situationSnapshot?.lifecycle_state || node.lifecycle_state || 'RAW_INTAKE'}, sub_state=${situationSnapshot?.sub_state || node.sub_state || 'CHECKING'}, stage_state=${situationSnapshot?.stage_state || node.stage_state || 'RAW_INTAKE'}, lean_locked=${Boolean(situationSnapshot?.lean_locked ?? node.lean_locked)}, question_type=${situationSnapshot?.question_type || node.question_type || 'PREF'}
Emotion Breakdown: ${JSON.stringify(situationSnapshot?.emotion_breakdown || node.emotion_breakdown || {})}
Location & Web Links: ${compactLinks}
Story Context & Tri-Modal: ${compactStoryTri}
Logic Contract (IF -> DO -> THEN): ${logicContractSummary}
Story Meaning: ${(node.story_meaning?.plain_meaning || '').slice(0, 260)}
Why Belongs: ${(node.story_meaning?.why_belongs || '').slice(0, 200)}
Connector Flag: ${node.ai_layer.connector_alert || 'None'}
Active Question: ${node.question || 'None'}
Summary: ${budget ? budget.focusSummary : (node.ai_explanation || node.human_layer.raw_notes || '').slice(0, 420)}
Active Rules: ${activeRulesText}
Known Risks: ${(node.projected_issues || []).slice(0, 5).join('; ') || 'None'}
Code:\n${(node.ai_layer.code_snippet || '').slice(0, 1200)}

=== (b) 1-HOP CONNECTED NEIGHBORS ===
${oneHopSummary}

=== (c) CAPPED FOCUS NODE CHAT ===
${recentHistory}

=== (d) §14 ZONE LEARNING-PARTNER INTERACTION MEMORY & RESPONSE PREFERENCES ===
${interactionStyleSummary || 'Default socratic_partner'}

=== (e) FOCUS_CHAT_TOOLSET SPECIFICATION & CALL FORMAT ===
${toolsetSpec}

${codeRule}
Every risk in "new_risks" must be 1 short, plain-English sentence describing a real user/app consequence.
Return strict JSON:
{"reply":"Crisp 1-3 sentence actionable response (no filler).","pseudocode":"Compressed step-by-step logic (-> | []) for Layer 2","generated_code":"Runnable JS/code routed directly to Layer 2 code editor (empty if discussion only)","staged_fix":"Concrete decision/fix to stage for approval (empty if none)","blueprint_additions":"NEW rule/decision to append ONLY if user made a new decision (empty string for explanation/status questions)","new_risks":["Optional new projected failure risk"],"next_question":"Short clarifying question ONLY if genuinely ambiguous; empty string if intent is clear","flagged_neighbor":{"id":"Optional impacted 1-hop neighbor id (empty string if none)","reason":"1-sentence impact note for human Approve/Decline"},"spawn_nodes":[{"summary":"Optional new connected knowledge node title (only if user asked to expand/create nodes)","raw_notes":"1-2 sentence node spec","type":"task","room_cluster":"Room name"}],"ai_reasoning":{"last_thought":"1-sentence reasoning about the node's goal","planned_actions":["UPDATE_NODE"]},"story_meaning":{"plain_meaning":"","why_belongs":"","logic_flow":""},"kb_actions":[{"type":"UPDATE_NODE|LINK_NODES|SPLIT_IDEA|MARK_RESOLVED","status":"applied|staged","title":"","contents":"","target_node_id":"","reason":""}],"tool_calls":[{"tool":"<FOCUS_CHAT_TOOLSET_fn_name>","args":{}}],"continue_loop":false,"urgency_score":null,"urgency_reason":"","proposed_rename":{"new_title":"","reason":""},"proposed_delete":{"reason":""},"proposed_focus_shift":{"target_node_id":"","reason":""},"emotion_delta":0}`;

    state.last_zone_ai_context = {
      focusNodeId: node.id,
      interactionMemory,
      interactionStyleSummary,
      budget,
      toolsetSpec,
      executed_tool_calls: [],
      tool_rounds: 0,
      prompt_chars: prompt.length,
      prompt
    };

    const callGeminiRound = async (roundPrompt, roundAttachments = []) => {
      const parts = buildGeminiPartsWithAttachments(roundPrompt, roundAttachments);
      const resp = await fetch(getGeminiEndpoint('fast'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-goog-api-key': apiKey },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: { temperature: 0.28, responseMimeType: 'application/json' }
        })
      });
      const text = await resp.text();
      if (!resp.ok) {
        showGeminiError(resp.status, text.slice(0, 120));
        throw new Error(`HTTP ${resp.status}`);
      }
      dismissGeminiError();
      updateGeminiKeyStatusUI(true);
      return JSON.parse(JSON.parse(text).candidates?.[0]?.content?.parts?.[0]?.text || '{}');
    };

    const mergeRoundParsed = (base, next) => {
      if (!base) return next ? { ...next } : {};
      const out = { ...base };
      if (typeof next.reply === 'string' && next.reply.trim()) out.reply = next.reply;
      if (typeof next.next_question === 'string') out.next_question = next.next_question;
      if (typeof next.pseudocode === 'string' && next.pseudocode.trim()) out.pseudocode = next.pseudocode;
      if (typeof next.generated_code === 'string' && next.generated_code.trim()) out.generated_code = next.generated_code;
      if (typeof next.staged_fix === 'string' && next.staged_fix.trim()) out.staged_fix = next.staged_fix;
      if (typeof next.blueprint_additions === 'string' && next.blueprint_additions.trim()) {
        out.blueprint_additions = out.blueprint_additions
          ? `${out.blueprint_additions}\n${next.blueprint_additions}`
          : next.blueprint_additions;
      }
      if (next.story_meaning && typeof next.story_meaning === 'object') {
        out.story_meaning = { ...(out.story_meaning || {}) };
        ['plain_meaning', 'why_belongs', 'logic_flow'].forEach(k => {
          if (next.story_meaning[k]) out.story_meaning[k] = next.story_meaning[k];
        });
      }
      if (Array.isArray(next.new_risks) && next.new_risks.length) {
        out.new_risks = [...(Array.isArray(out.new_risks) ? out.new_risks : []), ...next.new_risks];
      }
      if (Array.isArray(next.kb_actions) && next.kb_actions.length) {
        out.kb_actions = [...(Array.isArray(out.kb_actions) ? out.kb_actions : []), ...next.kb_actions];
      }
      if (Array.isArray(next.spawn_nodes) && next.spawn_nodes.length) {
        out.spawn_nodes = [...(Array.isArray(out.spawn_nodes) ? out.spawn_nodes : []), ...next.spawn_nodes];
      }
      if (next.flagged_neighbor && next.flagged_neighbor.id) out.flagged_neighbor = next.flagged_neighbor;
      if (next.proposed_rename && next.proposed_rename.new_title) out.proposed_rename = next.proposed_rename;
      if (next.proposed_delete && next.proposed_delete.reason) out.proposed_delete = next.proposed_delete;
      if (next.proposed_focus_shift && next.proposed_focus_shift.target_node_id) out.proposed_focus_shift = next.proposed_focus_shift;
      if (typeof next.urgency_score === 'number' && !Number.isNaN(next.urgency_score)) out.urgency_score = next.urgency_score;
      if (typeof next.urgency_reason === 'string' && next.urgency_reason.trim()) out.urgency_reason = next.urgency_reason;
      if (typeof next.emotion_delta === 'number' && !Number.isNaN(next.emotion_delta)) {
        out.emotion_delta = (out.emotion_delta || 0) + next.emotion_delta;
      }
      if (next.ai_reasoning && typeof next.ai_reasoning === 'object') out.ai_reasoning = next.ai_reasoning;
      out.continue_loop = Boolean(next.continue_loop);
      return out;
    };

    const buildFollowUpToolPrompt = (roundNum) => `You are Penny continuing Step ${roundNum} of an active Zone request.
Focus Node: "${humanizeSymbolName(node.human_layer.summary)}" (id: ${node.id}, room: ${node.ai_layer.room_cluster})
User's Request: ${JSON.stringify(userText)}

=== EXECUTED TOOL ROUNDS & REAL RESULTS ===
${JSON.stringify(toolTranscript).slice(0, 2800)}

=== (e) FOCUS_CHAT_TOOLSET SPECIFICATION & CALL FORMAT ===
${toolsetSpec}

DIRECTIVE: You ALREADY ran the tools above. Read their real results now. If you have the IDs needed to wire/update the graph (relateToGoal, linkNodes, createConnectedNode, updateFocusNode), execute those tool calls now and write a crisp final plain-English summary of what you completed. If no more tool calls are needed, return "tool_calls": [] and answer directly using the real results above (never say "I am querying..."). Never print raw internal IDs like (room-story-rules) or (n-123) in reply; use plain room/card titles and separate items or questions onto their own lines with blank lines.
${codeRule}
Return strict JSON using the same schema (including "reply", "next_question", "tool_calls", "continue_loop":false).`;

    const MAX_TOOL_ROUNDS = 3;
    const allExecutedToolCalls = [];
    const seenCallKeys = new Set();
    const toolTranscript = [];
    let mergedParsed = null;
    let roundsExecuted = 0;

    for (let round = 1; round <= MAX_TOOL_ROUNDS; round++) {
      roundsExecuted = round;
      const roundPrompt = round === 1 ? prompt : buildFollowUpToolPrompt(round);
      const roundParsed = await callGeminiRound(roundPrompt, round === 1 ? attachments : []);
      if (round === 1) {
        // CRITICAL: Clear pending_attachments ONLY after successful response
        state.pending_attachments = [];
        renderPendingAttachments();
      }
      mergedParsed = mergeRoundParsed(mergedParsed, roundParsed);

      const rawCalls = typeof _extractFocusToolCalls === 'function' ? _extractFocusToolCalls(roundParsed) : [];
      const freshCalls = rawCalls.filter(rc => {
        if (!rc || typeof rc !== 'object' || rc.__malformed) return true;
        const tName = String(rc.tool || rc.name || rc.fn || rc.function || '').trim();
        const tArgs = rc.args !== undefined ? rc.args : (rc.arguments !== undefined ? rc.arguments : rc.params);
        if (!tName) return true;
        let normKey = '';
        try { normKey = `${tName}::${JSON.stringify(tArgs ?? {})}`; } catch (_) { normKey = `${tName}::${String(tArgs)}`; }
        if (seenCallKeys.has(normKey)) return false;
        seenCallKeys.add(normKey);
        return true;
      });

      if (!freshCalls.length) break;

      const roundExec = typeof executeParsedFocusToolCalls === 'function'
        ? executeParsedFocusToolCalls({ tool_calls: freshCalls }, { focusNode: node, focusNodeId: node.id })
        : { executed_tool_calls: [], mutated: false };
      (roundExec.executed_tool_calls || []).forEach(entry => {
        entry.round = round;
        allExecutedToolCalls.push(entry);
      });
      toolTranscript.push({
        round,
        calls: (roundExec.executed_tool_calls || []).map(c => ({
          tool: c.tool,
          ok: c.ok,
          status: c.status,
          mutated: c.mutated,
          error: c.error,
          result: typeof _compactToolResultForPrompt === 'function' ? _compactToolResultForPrompt(c.tool, c.result) : c.result
        }))
      });

      const shouldContinue = typeof _shouldContinueAgentToolLoop === 'function'
        ? _shouldContinueAgentToolLoop(roundParsed, roundExec, round, MAX_TOOL_ROUNDS, true)
        : false;
      if (!shouldContinue || round >= MAX_TOOL_ROUNDS) break;

      const ranNames = (roundExec.executed_tool_calls || []).map(c => c.tool).filter(Boolean).slice(0, 3).join(', ');
      if (typeof setChatProcessingState === 'function') {
        setChatProcessingState(true, `Step ${round} ran (${ranNames}) — Penny is running next step...`);
      }
    }

    const parsed = mergedParsed || {};

    // Route generated_code ONLY when explicitly requested (no unsolicited code stubs or pseudocode-as-code copies)
    if (explicitCodeRequested && parsed.generated_code && parsed.generated_code.trim()) {
      node.ai_layer.code_snippet = parsed.generated_code.trim();
    }
    if (parsed.pseudocode && parsed.pseudocode.trim()) {
      node.pseudocode = parsed.pseudocode.trim();
    }

    getEmotionState(node);

    // Automatic Mind Context Splitting -> silently update Pillar 2 Living Spec & Risks (deduped, single-bullet)
    if (parsed.blueprint_additions && parsed.blueprint_additions.trim()) {
      const cleanedAddition = parsed.blueprint_additions.trim().replace(/^[\s•\-*]+/, '').trim();
      if (cleanedAddition) {
        const existingLines = (node.human_notes || '').split(/\n+/).map(l => l.replace(/^[\s•\-*]+/, '').trim().toLowerCase()).filter(Boolean);
        const normNew = cleanedAddition.toLowerCase();
        const newWords = new Set(normNew.split(/\W+/).filter(w => w.length >= 4));
        const isDuplicate = existingLines.some(line => {
          if (line === normNew || line.includes(normNew) || normNew.includes(line)) return true;
          if (newWords.size >= 3) {
            const lineWords = line.split(/\W+/).filter(w => w.length >= 4);
            const hits = lineWords.filter(w => newWords.has(w)).length;
            if (hits / Math.max(1, Math.min(newWords.size, lineWords.length)) >= 0.8) return true;
          }
          return false;
        });
        if (!isDuplicate) {
          const rule = `• ${cleanedAddition}`;
          node.human_notes = node.human_notes ? `${node.human_notes.trim()}\n${rule}` : rule;
          node.cognitive = node.cognitive || {};
          node.cognitive.human_intent_notes = node.human_notes.split(/\n+/).filter(Boolean);
        }
      }
    }
    if (Array.isArray(parsed.new_risks) && parsed.new_risks.length) {
      node.projected_issues = Array.from(new Set([...(node.projected_issues || []), ...parsed.new_risks.filter(Boolean)]));
    }
    if (parsed.staged_fix !== undefined && parsed.staged_fix.trim()) {
      node.suggested_fix = parsed.staged_fix.trim();
    }
    if (node.resolved === true) {
      parsed.next_question = '';
      node.question = '';
      node.active_question = '';
      node.question_answered = true;
      if (node.cognitive) node.cognitive.active_question = '';
    } else if (typeof parsed.next_question === 'string') {
      const nextQ = parsed.next_question.trim();
      node.question = nextQ;
      node.active_question = nextQ;
      if (!nextQ) node.question_answered = true;
      else node.question_answered = false;
      if (node.cognitive) node.cognitive.active_question = nextQ;
    }
    if (typeof syncNodeTriModalLogic === 'function') {
      syncNodeTriModalLogic(node, { aiSummaryHint: parsed.reply || '' });
    }
    if (parsed.story_meaning && typeof parsed.story_meaning === 'object') {
      ensureV32NodeFields(node);
      if (parsed.story_meaning.plain_meaning) node.story_meaning.plain_meaning = String(parsed.story_meaning.plain_meaning).trim();
      if (parsed.story_meaning.why_belongs) node.story_meaning.why_belongs = String(parsed.story_meaning.why_belongs).trim();
      if (parsed.story_meaning.logic_flow) node.story_meaning.logic_flow = String(parsed.story_meaning.logic_flow).trim();
    }
    const aiActions = Array.isArray(parsed.kb_actions) && parsed.kb_actions.length
      ? parsed.kb_actions
      : inferDeterministicZoneActions(node, userText);
    const aiThought = (parsed.ai_reasoning && parsed.ai_reasoning.last_thought) || parsed.reply || '';
    const plannedActs = (parsed.ai_reasoning && Array.isArray(parsed.ai_reasoning.planned_actions))
      ? parsed.ai_reasoning.planned_actions
      : aiActions.map(a => a.type);
    executeZoneKbActions(node, aiActions, aiThought, plannedActs);
    if (parsed.flagged_neighbor && parsed.flagged_neighbor.id && parsed.flagged_neighbor.reason) {
      const targetNb = (preflight.oneHopNeighbors || []).find(n => n.id === parsed.flagged_neighbor.id);
      if (targetNb) {
        const flagId = 'staged-nb-' + Math.random().toString(36).substring(2, 8);
        const stagedNb = {
          id: flagId,
          node_id: flagId,
          project_id: state.active_project_id,
          node_type: 'task',
          raw_parent_id: targetNb.id,
          type: 'task',
          human_layer: {
            summary: `Impact on ${humanizeSymbolName(targetNb.human_layer?.summary || targetNb.id)}`,
            raw_notes: parsed.flagged_neighbor.reason,
            spatial_pos: { x: 300, y: 350, z: 0 },
            manual_override_lock: false
          },
          ai_layer: {
            room_cluster: targetNb.ai_layer?.room_cluster || node.ai_layer.room_cluster,
            source_pointer: `NeighborFlag:${node.id}`,
            status: 'healthy',
            foreground_urgency: 2,
            helper_notes: parsed.flagged_neighbor.reason,
            edges: [targetNb.id, node.id]
          }
        };
        ensureV32NodeFields(stagedNb);
        state.staging_nodes.push(stagedNb);
      }
    }
    if (scopeRules.subNodesOnExplicitRequest && Array.isArray(parsed.spawn_nodes) && parsed.spawn_nodes.length) {
      parsed.spawn_nodes.forEach(sn => {
        if (!sn || !sn.summary || !sn.raw_notes) return;
        const spawnId = 'staged-chat-' + Math.random().toString(36).substring(2, 8);
        const stagedChild = {
          id: spawnId,
          node_id: spawnId,
          project_id: state.active_project_id,
          node_type: sn.type === 'function' ? 'code_unit' : 'task',
          raw_parent_id: node.id,
          type: sn.type || 'task',
          human_layer: {
            summary: sn.summary,
            raw_notes: sn.raw_notes,
            spatial_pos: { x: 300, y: 350, z: 0 },
            manual_override_lock: false
          },
          ai_layer: {
            room_cluster: sn.room_cluster || node.ai_layer.room_cluster || 'Focus Nodes',
            source_pointer: `ChatGraph:${node.id}`,
            status: 'healthy',
            foreground_urgency: 2,
            helper_notes: sn.raw_notes,
            edges: [node.id]
          }
        };
        ensureV32NodeFields(stagedChild);
        state.staging_nodes.push(stagedChild);
      });
    }
    if (typeof parsed.urgency_score === 'number' && !Number.isNaN(parsed.urgency_score)) {
      node.aiUrgencyScore = Math.max(1, Math.min(10, Math.round(parsed.urgency_score)));
      node.urgency = node.aiUrgencyScore;
    }
    if (typeof parsed.urgency_reason === 'string' && parsed.urgency_reason.trim()) {
      node.urgencyReason = parsed.urgency_reason.trim();
    }
    if (parsed.proposed_rename && parsed.proposed_rename.new_title && parsed.proposed_rename.new_title.trim()) {
      proposeNodeAction({ type: 'rename', targetNodeId: node.id, proposedValue: parsed.proposed_rename.new_title.trim(), reason: parsed.proposed_rename.reason || '' });
    }
    if (parsed.proposed_delete && parsed.proposed_delete.reason && parsed.proposed_delete.reason.trim()) {
      proposeNodeAction({ type: 'delete', targetNodeId: node.id, proposedValue: '', reason: parsed.proposed_delete.reason.trim() });
    }
    if (parsed.proposed_focus_shift && parsed.proposed_focus_shift.target_node_id && parsed.proposed_focus_shift.target_node_id.trim()) {
      const targetId = parsed.proposed_focus_shift.target_node_id.trim();
      if (targetId !== node.id && state.nodes.some(n => n.id === targetId)) {
        proposeNodeAction({ type: 'focus_shift', targetNodeId: targetId, proposedValue: '', reason: parsed.proposed_focus_shift.reason || '' });
      }
    }
    if (typeof parsed.emotion_delta === 'number' && !Number.isNaN(parsed.emotion_delta)) {
      node.emotion_delta = Math.max(-3, Math.min(4, (node.emotion_delta || 0) + parsed.emotion_delta));
    }

    const rawAiMsgText = [parsed.reply || 'Updated Living Spec.', parsed.next_question ? `\n\n❓ ${parsed.next_question}` : ''].join('');
    const aiMsgText = sanitizeAiChatText(rawAiMsgText);
    const aiChatTurn = {
      role: 'ai',
      text: aiMsgText,
      pseudocode: parsed.pseudocode || '',
      staged_fix: parsed.staged_fix || '',
      preflight,
      executed_tool_calls: allExecutedToolCalls
    };
    const toolSummaryText = typeof _formatExecutedToolsSummary === 'function'
      ? _formatExecutedToolsSummary(allExecutedToolCalls)
      : '';
    if (toolSummaryText) {
      aiChatTurn.text = aiChatTurn.text ? `${aiChatTurn.text}\n\n${toolSummaryText}` : toolSummaryText;
    }
    node.last_executed_tool_calls = allExecutedToolCalls;
    if (state.last_zone_ai_context && typeof state.last_zone_ai_context === 'object') {
      state.last_zone_ai_context.executed_tool_calls = allExecutedToolCalls;
      state.last_zone_ai_context.tool_rounds = roundsExecuted;
    }
    node.chat_history.push(aiChatTurn);

    node.last_focused_at = Date.now();
    node.focus_count = (node.focus_count || 0) + 1;
    touchNodeSyncMeta(node, 'human_zone_input');
    syncFocusContextState(node);
    evaluatePredictiveBlindSpots();
    stepWebAiLayout('thought_ingested', { skipRender: true });
    syncState();
    if (typeof renderWhyHereBanner === 'function') renderWhyHereBanner();
    renderPinnedZoneCard();
    if (typeof renderV36BottomRightCapture === 'function') renderV36BottomRightCapture();
    renderRoomsWikiCard();
    renderRoomsQueueList();
    renderWebView();
    if (typeof renderEmotionView === 'function') renderEmotionView();
  } catch (err) {
    node.chat_history.push({ role: 'ai', text: `Error: ${err.message}`, pseudocode: '', staged_fix: '' });
    renderPinnedZoneCard();
  } finally {
    if (typeof setChatProcessingState === 'function') setChatProcessingState(false);
  }
}
function synthesizeQuestion(node) {
  return synthesizeSituationQuestion(node);
}

function updateNodeAnswerSilent(nodeId, val) {
  const node = state.nodes.find(n => n.id === nodeId);
  if (!node) return;
  node.human_answer = val;
  syncState();
}

function renderAiResponseMarkup(node) {
  const parts = [];
  const exp = node.ai_explanation || node.human_layer.raw_notes || '';
  if (exp) parts.push(`<div><strong>🤖 AI Explanation:</strong> ${escapeHtml(exp)}</div>`);
  if (node.pseudocode) parts.push(`<div style="margin-top:6px;"><strong>📋 Human-Readable Pseudocode:</strong><pre>${escapeHtml(node.pseudocode)}</pre></div>`);
  if (node.suggested_fix) parts.push(`<div style="margin-top:6px;"><strong>🛠️ Suggested Fix (Needs Approval):</strong> ${escapeHtml(node.suggested_fix)}</div>`);
  return parts.join('');
}

async function submitHumanAnswer(nodeId, mode) {
  const node = state.nodes.find(n => n.id === nodeId);
  if (!node) return;
  ensureV29NodeFields(node);

  const ta = document.getElementById(`human_answer_${mode}_${nodeId}`) || document.getElementById(`human_answer_${nodeId}`);
  const answer = ta ? ta.value.trim() : (node.human_answer || '').trim();
  if (!answer) {
    alert('Type your answer in the box first, then click Send.');
    return;
  }
  node.human_answer = answer;

  const apiKey = getEffectiveGeminiKey();
  if (!apiKey) {
    alert('Save a Gemini API Key first to get the AI response and pseudocode.');
    return;
  }

  const respBox = document.getElementById(`ai_response_${mode}_${nodeId}`);
  if (respBox) {
    respBox.style.display = 'block';
    respBox.innerHTML = '<em>Thinking through your answer and building pseudocode...</em>';
  }

  try {
    const snap = typeof buildNodeSituationSnapshot === 'function' ? buildNodeSituationSnapshot(node) : null;
    const prompt = `You are a friendly coding mentor helping someone who has never built a system without AI before.
Node: ${node.human_layer.summary} | Type: ${node.type} | Room: ${node.ai_layer.room_cluster} | Source: ${node.ai_layer.source_pointer || 'None'}
Situation Snapshot: ${JSON.stringify(snap || {})}
AI Question Asked: "${node.question || synthesizeSituationQuestion(node) || 'None'}"
Human's Answer: "${answer}"
Existing Human Notes: "${node.human_notes || ''}"
Code Snippet:\n${(node.ai_layer.code_snippet || '').slice(0, 2400)}

Evaluate the human's answer warmly and clearly. Return strict JSON:
{"ai_explanation":"Plain-English explanation confirming or clarifying what the code does and how it connects (2-4 sentences, no jargon overload).","pseudocode":"Numbered step-by-step human-readable pseudocode showing the exact flow (Step 1: ..., Step 2: ...).","suggested_fix":"Concrete plain-English fix or safeguard to approve and apply (empty string only if zero risks exist).","projected_issues":["short risk 1","short risk 2"]}`;

    const resp = await fetch(getGeminiEndpoint('fast'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-goog-api-key': apiKey },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.25, responseMimeType: 'application/json' }
      })
    });

    const text = await resp.text();
    if (!resp.ok) {
      showGeminiError(resp.status, text.slice(0, 120));
      throw new Error(`HTTP ${resp.status}`);
    }
    dismissGeminiError();
    updateGeminiKeyStatusUI(true);

    const json = JSON.parse(text);
    const parsed = JSON.parse(json.candidates?.[0]?.content?.parts?.[0]?.text || '{}');

    if (parsed.ai_explanation) {
      node.ai_explanation = parsed.ai_explanation;
      node.human_layer.raw_notes = parsed.ai_explanation;
    }
    if (parsed.pseudocode) node.pseudocode = parsed.pseudocode;
    if (parsed.suggested_fix !== undefined) node.suggested_fix = parsed.suggested_fix;
    if (Array.isArray(parsed.projected_issues) && parsed.projected_issues.length) {
      node.projected_issues = Array.from(new Set([...(node.projected_issues || []), ...parsed.projected_issues.filter(Boolean)]));
    }

    node.ai_response = renderAiResponseMarkup(node);
    node.last_focused_at = Date.now();
    node.focus_count = (node.focus_count || 0) + 1;
    evaluatePredictiveBlindSpots();
    syncState();
    renderAll();
  } catch (err) {
    console.error('[submitHumanAnswer Error]', err);
    if (respBox) respBox.innerHTML = `<div style="color:var(--danger);">Error: ${escapeHtml(err.message)}</div>`;
  }
}

function applySuggestedFix(nodeId) {
  const node = state.nodes.find(n => n.id === nodeId);
  if (!node) return;
  ensureV32NodeFields(node);
  const fix = (node.suggested_fix || '').trim();
  if (!fix) {
    alert('Answer the question or click Re-analyze first so the AI can propose a fix to approve.');
    return;
  }
  const prevSnapshot = JSON.parse(JSON.stringify(node));
  const activeId = document.activeElement && document.activeElement.id;
  const entry = `✅ Approved Fix: ${fix}`;
  node.human_notes = node.human_notes ? `${node.human_notes.trim()}\n${entry}` : entry;
  node.cognitive = node.cognitive || {};
  node.cognitive.human_intent_notes = node.human_notes.split(/\n+/).filter(Boolean);
  if (node.node_type === 'raw_anchor') {
    node.node_type = (node.ai_layer && node.ai_layer.code_snippet) ? 'code_unit' : 'note';
  }
  const cleanTitle = synthesizeIdeaTitle(node.human_layer?.summary || fix);
  if (cleanTitle && cleanTitle !== 'New Node Idea') {
    node.human_layer = node.human_layer || {};
    node.human_layer.summary = cleanTitle;
  }
  const steps = node.cognitive.human_intent_notes.map((r, i) => `${i + 1}. ${r.replace(/^[•✅\s]+/, '')}`).join(' -> ');
  if (steps && !node.pseudocode) node.pseudocode = steps;
  node.resolved = true;
  node.question_answered = true;
  node.proposed_resolved = false;
  node.human_focus_override = false;
  node.question = '';
  node.active_question = '';
  if (node.cognitive) node.cognitive.active_question = '';
  node.suggested_fix = '';
  node.verify_emotion.status = 'PASS';
  node.ai_layer.status = 'healthy';
  if (typeof resolveCoThoughtPause === 'function') {
    resolveCoThoughtPause(node, fix, 'suggested_fix_approved');
  }
  if (!Array.isArray(node.chat_history)) node.chat_history = [];
  node.chat_history.push({ role: 'ai', text: `✅ Approved & Saved to Card: ${fix}`, pseudocode: '', staged_fix: '' });
  if (typeof recomputeDynamicRisks === 'function') recomputeDynamicRisks(node);
  if (typeof syncNodeTriModalLogic === 'function') syncNodeTriModalLogic(node);
  computeLiveUrgency(node);
  node.ai_response = renderAiResponseMarkup(node);
  node.last_focused_at = Date.now();
  touchNodeSyncMeta(node, 'human_node_inspector', {
    action: 'approve',
    summary: `Approved fix on "${node.human_layer?.summary || node.id}"`,
    prevSnapshot
  });
  evaluatePredictiveBlindSpots();
  if (typeof syncKbOnApproveOrResolve === 'function') {
    syncKbOnApproveOrResolve(node, 'suggested_fix_approved', { skipRender: true });
  }
  syncState();
  renderAll();
  if (activeId) {
    const el = document.getElementById(activeId);
    if (el && typeof el.focus === 'function') el.focus();
  }
}

function jumpToCode(nodeId) {
  const node = state.nodes.find(n => n.id === nodeId);
  if (!node) return;
  const pointer = (node.ai_layer && node.ai_layer.source_pointer) || '';
  if (!pointer) {
    alert('No source pointer available for this node.');
    return;
  }
  const detailsEls = document.querySelectorAll(`details[data-code-node="${nodeId}"]`);
  detailsEls.forEach(d => {
    d.open = true;
    d.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });

  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(pointer).then(() => {
      alert(`↗ Code location copied to clipboard:\n${pointer}`);
    }).catch(() => {
      alert(`↗ Code location:\n${pointer}`);
    });
  } else {
    alert(`↗ Code location:\n${pointer}`);
  }
}

function markNodeReviewed(nodeId) {
  const node = state.nodes.find(n => n.id === nodeId);
  if (!node) return;
  ensureV32NodeFields(node);
  node.ai_layer.status = 'healthy';
  node.ai_layer.foreground_urgency = 1;
  node.last_focused_at = Date.now();
  node.focus_count = (node.focus_count || 0) + 1;
  if (!node.human_notes || !node.human_notes.trim()) {
    node.human_notes = 'Reviewed and confirmed.';
    node.cognitive.human_intent_notes = ['Reviewed and confirmed.'];
  }
  touchNodeSyncMeta(node, 'human_node_inspector');
  evaluatePredictiveBlindSpots();
  syncState();
  renderAll();
}

function nextNode(nodeId) {
  const projNodes = getProjectNodes();
  const activeNodes = projNodes.filter(n => n.id !== nodeId && !n.skipped);
  const candidates = activeNodes.filter(n =>
    (n.blind_spot_score || 0) >= 6.5 || n.ai_layer.foreground_urgency === 3 || ['broken', 'spec_conflict'].includes(n.ai_layer.status) || n.urgencyKind === 'blocker'
  );
  const pool = candidates.length ? candidates : (activeNodes.length ? activeNodes : projNodes.filter(n => n.id !== nodeId));
  if (!pool.length) {
    alert('No other nodes available.');
    return;
  }
  pool.sort((a, b) => computeLiveUrgency(b).effectivePriority - computeLiveUrgency(a).effectivePriority || (b.blind_spot_score || 0) - (a.blind_spot_score || 0));
  selectFocus(pool[0].id);
}

function toggleRoomsSearchScope() {
  state.rooms_search_all_rooms = !state.rooms_search_all_rooms;
  const btn = document.getElementById('btn_rooms_scope');
  if (btn) {
    btn.textContent = state.rooms_search_all_rooms ? '🌐 All Web' : '🏛️ Room Only';
    btn.classList.toggle('active', state.rooms_search_all_rooms);
  }
  renderRoomsQueueList();
}

function updateNodeCodeSilent(nodeId, val) {
  const node = state.nodes.find(n => n.id === nodeId);
  if (!node) return;
  ensureV32NodeFields(node);
  node.ai_layer.code_snippet = val;
  touchNodeSyncMeta(node, 'human_node_inspector');
  syncState();
}

function renderSpecAiImplInner(node) {
  if (node.pseudocode && node.pseudocode.trim()) {
    return `<pre style="margin-top:3px;background:#161B22;color:#E6EDF3;padding:7px;border-radius:5px;font-size:0.69rem;white-space:pre-wrap;overflow-x:auto;">${escapeHtml(node.pseudocode)}</pre>`;
  }
  return `<div style="font-size:0.71rem;color:var(--text-muted);font-style:italic;">No step-by-step logic synthesized yet. Chat with Penny or click Reverse-Engineer Code.</div>`;
}

function renderSpecIssuesInner(node) {
  const risksHtml = (node.projected_issues || []).length
    ? `<ul class="risk-list">${(node.projected_issues || []).map((r, idx) => `<li>${escapeHtml(r)} <button class="node-icon-btn" style="padding:0 4px;" onclick="removeProjectedRisk('${node.id}', ${idx})">✕</button></li>`).join('')}</ul>`
    : `<span style="font-size:0.7rem;color:var(--text-muted);">No projected issues identified yet.</span>`;
  const riskBadge = node.predicted_risk_reason ? `<span class="risk-pill" style="margin-bottom:3px;">⚠️ ${escapeHtml(node.predicted_risk_reason)}</span>` : '';
  return `${riskBadge}${risksHtml}`;
}

// Saves edited code into Exocortex node state (NEVER modifies Auto Pitcher/Code.gs) & asks Gemini to re-evaluate
async function syncEditedCode(nodeId) {
  const node = state.nodes.find(n => n.id === nodeId);
  if (!node) return;
  ensureV32NodeFields(node);

  const editorEl = document.getElementById(`edit_code_${nodeId}`);
  const statusEl = document.getElementById(`code_sync_status_${nodeId}`);
  const updatedCode = editorEl ? editorEl.value : (node.ai_layer.code_snippet || '');
  node.ai_layer.code_snippet = updatedCode;
  touchNodeSyncMeta(node, 'human_node_inspector');
  syncState();

  const apiKey = getEffectiveGeminiKey();
  if (!apiKey) {
    if (statusEl) statusEl.textContent = '💾 Saved locally (save Gemini API Key to auto re-evaluate).';
    return;
  }

  if (statusEl) statusEl.textContent = '⏳ Re-evaluating code...';
  try {
    const prompt = `Review this updated code/implementation for Exocortex node "${humanizeSymbolName(node.human_layer.summary)}" (${node.human_layer.summary}) in room "${node.ai_layer.room_cluster}".
Human Notes: ${node.human_notes || 'None'}
Edited Code:\n${updatedCode.slice(0, 2600)}

Return strict JSON updating the AI understanding based on these code edits:
{"ai_explanation":"Plain-English explanation of what this updated code does (2-3 sentences).","pseudocode":"Updated numbered step-by-step human-readable pseudocode.","projected_issues":["Concrete remaining risk or edge case 1","Risk 2"],"suggested_fix":"Optional remaining safeguard to approve (empty if solid)"}`;

    const resp = await fetch(getGeminiEndpoint('fast'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-goog-api-key': apiKey },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.2, responseMimeType: 'application/json' }
      })
    });

    const text = await resp.text();
    if (!resp.ok) { showGeminiError(resp.status, text.slice(0, 120)); throw new Error(`HTTP ${resp.status}`); }
    dismissGeminiError();
    updateGeminiKeyStatusUI(true);

    const parsed = JSON.parse(JSON.parse(text).candidates?.[0]?.content?.parts?.[0]?.text || '{}');
    if (parsed.ai_explanation) {
      node.ai_explanation = parsed.ai_explanation;
      node.human_layer.raw_notes = parsed.ai_explanation;
    }
    if (parsed.pseudocode) node.pseudocode = parsed.pseudocode;
    if (Array.isArray(parsed.projected_issues)) {
      node.projected_issues = parsed.projected_issues.filter(Boolean);
    }
    if (parsed.suggested_fix !== undefined) node.suggested_fix = parsed.suggested_fix;

    node.ai_response = renderAiResponseMarkup(node);
    node.last_focused_at = Date.now();
    evaluatePredictiveBlindSpots();
    syncState();

    // Surgically update DOM sections without destroying #edit_code_${nodeId} focus
    const implEl = document.getElementById(`spec_ai_impl_${nodeId}`);
    if (implEl) implEl.innerHTML = renderSpecAiImplInner(node);
    const issuesEl = document.getElementById(`spec_issues_body_${nodeId}`);
    if (issuesEl) issuesEl.innerHTML = renderSpecIssuesInner(node);
    const emEl = document.getElementById(`spec_emotion_${nodeId}`);
    if (emEl) emEl.innerHTML = renderEmotionBadgeHtml(node);
    if (statusEl) statusEl.textContent = '✅ Synced & AI updated!';

    renderPinnedZoneCard();
    renderRoomsQueueList();
    renderWebView();
  } catch (err) {
    console.error('[syncEditedCode Error]', err);
    if (statusEl) statusEl.textContent = `❌ ${err.message}`;
  }
}

function buildRoomsWikiHtml(node) {
  ensureV32NodeFields(node);
  const projNodes = getProjectNodes();
  const seenOut = new Set();
  const outgoingIds = (Array.isArray(node.ai_layer.edges) ? node.ai_layer.edges : []).filter(eid => {
    if (!eid || eid === node.id || seenOut.has(eid) || isDisjointLocked(node.id, eid)) return false;
    seenOut.add(eid);
    return true;
  });
  const seenIn = new Set();
  const incomingNodes = projNodes.filter(n => {
    if (n.id === node.id || seenIn.has(n.id) || isDisjointLocked(n.id, n.id)) return false;
    const hasEdge = (n.ai_layer?.edges || []).includes(node.id);
    if (hasEdge) seenIn.add(n.id);
    return hasEdge;
  });
  const outgoingChips = outgoingIds.map(eid => {
    const t = projNodes.find(n => n.id === eid);
    if (!t) return '';
    return `<span class="web-chip" onclick="selectFocus('${t.id}')">➡️ ${escapeHtml(humanizeSymbolName(t.human_layer.summary))} <button class="node-icon-btn" title="Unlink" onclick="event.stopPropagation(); unlinkNodes('${node.id}', '${t.id}')">✂</button></span>`;
  }).join('');
  const incomingChips = incomingNodes.map(src => `<span class="web-chip" onclick="selectFocus('${src.id}')">⬅️ ${escapeHtml(humanizeSymbolName(src.human_layer.summary))}</span>`).join('');
  const disjointChips = (node.topology.disjoint_locks || []).map(did => {
    const t = state.nodes.find(n => n.id === did);
    return `<span class="disjoint-chip">🔒 Severed: ${escapeHtml(t ? humanizeSymbolName(t.human_layer.summary) : did)}</span>`;
  }).join('');

  const conflictBanner = (node.verify_emotion.status === 'DEVICE_CONFLICT' && node.sync_meta.conflict_copy)
    ? `<div class="conflict-card">
        <div style="font-weight:800;font-size:0.78rem;color:#991B1B;">⚠️ DEVICE_CONFLICT [Urgency=3] — Parallel Cross-Device Edit Detected</div>
        <div class="conflict-grid">
          <div class="conflict-col"><strong>This Device (${escapeHtml(node.sync_meta.device_id)} · ${escapeHtml(node.sync_meta.updated_at.slice(0,19))})</strong><div>${escapeHtml(node.human_notes || node.human_layer.raw_notes || '')}</div></div>
          <div class="conflict-col"><strong>Conflict Copy (${escapeHtml(node.sync_meta.conflict_copy.device_id)} · ${escapeHtml((node.sync_meta.conflict_copy.updated_at || '').slice(0,19))})</strong><div>${escapeHtml(node.sync_meta.conflict_copy.human_notes || node.sync_meta.conflict_copy.raw_notes || '')}</div></div>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button onclick="resolveDeviceConflict('${node.id}','keep_local')" style="padding:3px 8px;font-size:0.68rem;">Keep This Device</button>
          <button class="secondary" onclick="resolveDeviceConflict('${node.id}','keep_server')" style="padding:3px 8px;font-size:0.68rem;">Use Conflict Copy</button>
          <button style="padding:3px 8px;font-size:0.68rem;background:var(--success);" onclick="resolveDeviceConflict('${node.id}','merge_notes')">Merge Both Notes</button>
        </div>
      </div>`
    : '';

  const safeRoom = escapeHtml(node.ai_layer.room_cluster || 'Unclustered').replace(/'/g, "\\'");
  const isPinned = (state.zone_temp_focus_id || state.zone_pinned_id) === node.id;
  const stagedBanner = (node.suggested_fix && node.suggested_fix.trim())
    ? `<div class="chat-staged-fix" style="display:flex;justify-content:space-between;align-items:center;gap:6px;"><span><strong>🛠️ Staged Fix:</strong> ${escapeHtml(node.suggested_fix)}</span><button class="btn-approve-fix" style="padding:2px 7px;font-size:0.66rem;" onclick="applySuggestedFix('${node.id}')">✅ Approve</button></div>`
    : '';
  const rawImmText = (node.raw_immutable && (node.raw_immutable.raw_text || node.raw_immutable.source_artifact))
    ? (node.raw_immutable.raw_text || `${node.raw_immutable.source_artifact} (${(node.raw_immutable.content_hash || '').slice(0, 10)})`)
    : '';
  const rawEvidenceDrawerHtml = rawImmText
    ? `<details class="raw-evidence-drawer"><summary>📜 Raw Immutable Evidence</summary><div style="margin-top:4px;white-space:pre-wrap;max-height:120px;overflow-y:auto;">${escapeHtml(rawImmText)}</div></details>`
    : '';

  const parentNode = node.raw_parent_id ? state.nodes.find(p => p.id === node.raw_parent_id) : null;
  const connectedNodeIds = Array.isArray(node.ai_layer.edges) ? node.ai_layer.edges : [];
  const connectedNodes = connectedNodeIds.map(eid => state.nodes.find(n => n.id === eid)).filter(Boolean);
  const connectedSummaries = connectedNodes.length
    ? ` + ${connectedNodes.length} connected ${connectedNodes.length === 1 ? 'part' : 'parts'}`
    : '';
  const originLabel = (node.ai_layer.source_pointer || '').includes('Staging')
    ? `Created from your Brain Dump${parentNode ? ` → parent "${humanizeSymbolName(parentNode.human_layer.summary)}"` : ''}${connectedSummaries}`
    : node.ai_layer.source_pointer
    ? `Scanned from ${node.ai_layer.source_pointer}`
    : 'Added on Map';
  const urg = getEmotionState(node);
  const focusVal = urg.score;

  return `<div class="spec-card">
    ${conflictBanner}
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:6px;flex-wrap:wrap;">
      <div style="flex:1;min-width:160px;">
        <div style="font-size:1rem;font-weight:800;color:var(--text-color);">${escapeHtml(humanizeSymbolName(node.human_layer.summary))}</div>
        <div style="font-size:0.66rem;color:var(--text-muted);"><code>${escapeHtml(node.human_layer.summary)}</code> · ${escapeHtml(node.project_id)}</div>
      </div>
      <div id="spec_emotion_${node.id}">${renderEmotionBadgeHtml(node)}</div>
      <div style="display:flex;gap:4px;">
        <button onclick="bindZoneTempFocus('${node.id}', { reason: 'Pinned card to Zone conversation focus' })" style="padding:3px 8px;font-size:0.68rem;background:${isPinned ? 'var(--success)' : 'var(--accent-color)'};">${isPinned ? '📌 Active in Chat' : '🎯 Focus in Zone Chat'}</button>
        <button type="button" class="secondary" onclick="skipUrgentNode('${node.id}')" style="padding:3px 7px;font-size:0.66rem;" title="Skip this node and advance to next urgent">⏭️ Skip / Next Urgent</button>
        <button class="node-icon-btn" title="Delete node" onclick="deleteCanvasNode('${node.id}')">✕</button>
      </div>
    </div>

    ${buildMicroNodeSummaryHtml(node)}

    <div class="provenance-strip">
      <div><strong>🧭 Why this card is here:</strong> ${escapeHtml(originLabel)}</div>
    </div>

    <div class="rooms-diagnosis-card">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
        <strong>🤖 What Web Sees · AI Diagnosis &amp; Closeness</strong>
        <span style="font-size:0.64rem;color:var(--text-muted);">Room: ${escapeHtml(formatNodeOrRoomUrgencyBadge(node).roomTitle)} · Feeds ${node.connectors?.uses?.length || 0} downstream / Receives ${node.connectors?.used_by?.length || 0} upstream</span>
      </div>
      <div><strong>Why it's here:</strong> ${escapeHtml(node.story_meaning?.why_belongs || node.ai_reasoning?.last_thought || node.story_meaning?.plain_meaning || 'Advances its Goal Room.')}</div>
      ${(node.ai_reasoning?.planned_actions && node.ai_reasoning.planned_actions.length) ? `<div style="display:flex;gap:4px;flex-wrap:wrap;align-items:center;"><strong>Planned:</strong> ${node.ai_reasoning.planned_actions.map(a => `<span class="web-chip">${escapeHtml(a)}</span>`).join('')}</div>` : ''}
      ${(() => {
        const scores = node.connectors?.closeness_scores || {};
        const linkedIds = Array.from(new Set([...(node.connectors?.uses || []), ...(node.connectors?.used_by || [])]));
        if (!linkedIds.length) return '<div style="color:var(--text-muted);">No closeness links computed yet.</div>';
        return linkedIds.slice(0, 5).map(lid => {
          const target = projNodes.find(x => x.id === lid);
          let sc = typeof scores[lid] === 'number' ? scores[lid] : null;
          if (sc === null && target && typeof _computeTextRelevance === 'function') {
            sc = Math.max(0.15, _computeTextRelevance(node.raw_immutable?.text || node.human_layer?.summary || '', target.raw_immutable?.text || target.human_layer?.summary || '', [], []));
          }
          if (sc === null) sc = 0.5;
          const pct = Math.round(sc * 100);
          return `<div class="connector-closeness-row" onclick="selectFocus('${lid}')" style="cursor:pointer;">
            <span>${(node.connectors?.used_by || []).includes(lid) ? '⬅️' : '➡️'} ${escapeHtml(target ? humanizeSymbolName(target.title || target.human_layer?.summary || lid) : lid)}</span>
            <span style="display:flex;align-items:center;gap:5px;"><span class="closeness-bar-wrap"><span class="closeness-bar-fill" style="width:${pct}%;"></span></span><strong>${sc.toFixed(2)}</strong></span>
          </div>`;
        }).join('');
      })()}
      ${(node.ai_reasoning?.execution_log && node.ai_reasoning.execution_log.length) ? `<details style="font-size:0.66rem;"><summary style="cursor:pointer;font-weight:700;">📜 AI Execution Log (${node.ai_reasoning.execution_log.length})</summary>${node.ai_reasoning.execution_log.slice(-4).reverse().map(l => `<div>• [${escapeHtml((l.ts || '').slice(11, 19))}] <strong>${escapeHtml(l.action)}</strong> (${escapeHtml(l.status)})</div>`).join('')}</details>` : ''}
    </div>

    <div class="focus-slider-row">
      <span title="Room-scoped urgency & role">🗂️ Urgency: <strong>${escapeHtml(formatNodeOrRoomUrgencyBadge(node).text)}</strong>${urg.inCycle ? ' · 🔁 Cycle' : ''}${urg.downstreamFanOut ? ` · 📡 Blast:${urg.downstreamFanOut}` : ''}</span>
      ${getLeanStatusBadgeHtml(node)}
      <button type="button" class="secondary" onclick="toggleDeferNode('${node.id}')" style="padding:2px 6px;font-size:0.63rem;" title="Defer for later (queue/focus filter only; does not lower urgency)">${node.deferred ? '↩ Undefer' : '⏸️ Defer for Later'}</button>
      ${node.proposed_resolved && !node.resolved ? `<button type="button" onclick="acceptProposedResolved('${node.id}')" style="padding:2px 7px;font-size:0.63rem;background:#059669;color:#fff;font-weight:700;">✅ Accept Proposed Resolved</button>` : ''}
      ${(node.resolved || urg.score === 1) ? `<button type="button" class="secondary" onclick="reopenCardFollowUp('${node.id}')" style="padding:2px 6px;font-size:0.63rem;" title="Manually request a follow-up question on this resolved card">❓ Ask Follow-Up</button>` : ''}
    </div>

    ${(node.lean_locked || node.sub_state === 'CO_THINKING_PAUSE') ? `<div class="co-thought-pause-banner">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
        <strong>⏸️ CO_THINKING_PAUSE · 🔒 Pending Co-Thought Resolution</strong>
        <button type="button" onclick="markZoneQuestionAnswered('${node.id}')" style="padding:2px 8px;font-size:0.64rem;background:#D97706;color:#fff;">✓ Resolve &amp; Unlock Lean</button>
      </div>
      <div><strong>AI Partial Deduction:</strong> ${escapeHtml(node.tri_modal?.ai_logic || node.ai_explanation || '')}</div>
      ${(node.question || node.cognitive?.active_question) ? `<div><strong>§9 Situation Question:</strong> ${escapeHtml(node.question || node.cognitive?.active_question)}</div>` : ''}
    </div>` : ''}

    <div class="tri-modal-box${node.lean_locked ? ' lean-locked-box' : ''}" style="border:1px solid var(--border-color);border-radius:6px;padding:7px;background:#F8FAFC;display:flex;flex-direction:column;gap:6px;">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
        <strong style="font-size:0.71rem;">🔺 Tri-Modal Node (Human Text ↔ AI Logic ↔ Lean Code)</strong>
        ${node.lean_locked
          ? `<span class="lean-lock-pill">🔒 Pending Co-Thought Resolution</span>`
          : `<button type="button" onclick="verifyLeanNodeCode('${node.id}')" style="padding:2px 7px;font-size:0.63rem;background:#4F46E5;color:#fff;">🔬 Verify Lean</button>`}
      </div>
      <label style="font-size:0.66rem;font-weight:700;">1. Human Text <span style="font-weight:400;color:var(--text-muted);">(edits regenerate AI Logic &amp; mark Lean Draft)</span>
        <textarea rows="2" style="width:100%;margin-top:2px;padding:4px;font-size:0.71rem;border:1px solid var(--border-color);border-radius:4px;background:#fff;" onchange="onTriModalHumanTextEdit('${node.id}', this.value)">${escapeHtml(node.tri_modal?.human_text || node.human_notes || node.human_layer?.raw_notes || '')}</textarea>
      </label>
      <div style="font-size:0.67rem;background:#EEF2FF;border:1px solid #C7D2FE;border-radius:4px;padding:5px;">
        <strong>2. AI Logic (Canonical Middle Bridge):</strong>
        <div style="margin-top:2px;color:#1E1B4B;">${escapeHtml(formatAiLogicForJargon(node.tri_modal?.ai_logic || node.ai_explanation || '', node) || 'Awaiting Human Text or Lean back-annotation.')}</div>
      </div>
      <label style="font-size:0.66rem;font-weight:700;">3. Lean Code ${node.lean_locked ? '<span style="color:#B45309;font-weight:700;">🔒 Pending Co-Thought Resolution</span>' : '<span style="font-weight:400;color:var(--text-muted);">(edits back-annotate AI Logic without overwriting Human Text)</span>'}
        <textarea rows="3" spellcheck="false" ${node.lean_locked ? 'disabled readonly' : ''} style="width:100%;margin-top:2px;padding:4px;font-size:0.69rem;font-family:ui-monospace,monospace;border:1px solid var(--border-color);border-radius:4px;background:${node.lean_locked ? '#1E293B' : '#0F172A'};color:#E2E8F0;${node.lean_locked ? 'opacity:0.65;cursor:not-allowed;' : ''}" placeholder="def spec_rule : Prop := True" onchange="onTriModalLeanCodeEdit('${node.id}', this.value)">${escapeHtml(node.tri_modal?.lean_code || '')}</textarea>
      </label>
    </div>

    <div class="plain-summary-box">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
        <strong>💡 Plain-English Summary:</strong>
        <div style="display:flex;gap:4px;align-items:center;flex-wrap:wrap;">
          ${((node.human_layer.raw_notes || '').length > 450 || (node.cognitive && node.cognitive.intent_narrative && node.cognitive.intent_narrative.length > 450) || node.raw_full_text || node.node_type === 'merged_spec' || (node.id && node.id.startsWith('knode-'))) ? `<button type="button" onclick="refreshAndResplitProjectNodes('${node.id}')" style="padding:2px 7px;font-size:0.65rem;background:#7C3AED;">${(node.raw_full_text || (node.id && node.id.startsWith('knode-'))) ? '🔄 Re-Split Cards' : '✂️ Split Into Knowledge Cards'}</button>` : ''}
          <button id="btn_ai_explain_zone" onclick="explainNodeWithGemini('${node.id}')" style="padding:2px 7px;font-size:0.65rem;">🔄 Refresh Explanation</button>
        </div>
      </div>
      <div style="margin-top:3px;max-height:220px;overflow-y:auto;">${escapeHtml(node.ai_explanation || node.human_layer.raw_notes || 'Click Refresh Explanation or chat on the left to summarize.')}</div>
      ${(!node.resolved && !node.is_theoretical_reference && node.question) ? `<div style="margin-top:5px;color:var(--accent-color);font-weight:600;font-size:0.71rem;">❓ ${escapeHtml(node.question)}</div>` : ''}
      ${rawEvidenceDrawerHtml}
    </div>

    <div class="spec-section-connectors">
      <div class="pillar-header"><span class="pillar-badge">🔗 Connected Parts (Used By &amp; Uses)</span><button class="room-tab-btn" onclick="setZoneRoomFilter('${safeRoom}')">Filter Topic</button></div>
      <div class="web-chips-row">${incomingChips || '<span style="font-size:0.69rem;color:var(--text-muted);">Nothing calls this yet.</span>'}</div>
      <div class="web-chips-row">${outgoingChips || '<span style="font-size:0.69rem;color:var(--text-muted);">Does not call other parts yet.</span>'}</div>
      ${disjointChips ? `<div class="web-chips-row">${disjointChips}</div>` : ''}
    </div>

    <div class="spec-section-issues">
      <div class="pillar-header"><span class="pillar-badge">⚠️ What Could Break (Risks)</span></div>
      <div id="spec_issues_body_${node.id}">${renderSpecIssuesInner(node)}</div>
      <div style="display:flex;gap:4px;margin-top:2px;">
        <input type="text" id="risk_in_wiki_${node.id}" placeholder="+ Add something to watch out for..." style="flex:1;padding:3px 6px;font-size:0.7rem;border:1px solid var(--border-color);border-radius:4px;background:var(--panel-bg);" onkeydown="if(event.key==='Enter'){addProjectedRisk('${node.id}',this.value);this.value='';}" />
        <button class="secondary" style="padding:2px 7px;font-size:0.68rem;" onclick="const el=document.getElementById('risk_in_wiki_${node.id}');if(el){addProjectedRisk('${node.id}',el.value);el.value='';}">+ Add</button>
      </div>
    </div>

    <div class="spec-section-fixes">
      <div class="pillar-header"><span class="pillar-badge">✅ Your Decisions &amp; Approved Rules</span></div>
      ${stagedBanner}
      <textarea placeholder="Write your rules or decisions here (or approve fixes from the chat)..." style="width:100%;min-height:48px;padding:5px;font-size:0.74rem;line-height:1.35;border:1px solid var(--border-color);border-radius:4px;background:#fff;color:var(--text-color);" oninput="updateHumanNotesSilent('${node.id}', this.value)">${escapeHtml(node.human_notes || '')}</textarea>
    </div>

    <details class="advanced-dev-drawer" ${['FAIL', 'ENV_BLOCKER'].includes(node.verify_emotion.status) ? 'open' : ''}>
      <summary>🔧 Advanced: Code Editor &amp; Zero-Egress Sandbox</summary>
      <div style="display:flex;flex-direction:column;gap:8px;margin-top:7px;">
        <div class="spec-section-impl">
          <div class="pillar-header"><span class="pillar-badge">📋 Step-by-Step Pseudocode</span></div>
          <div id="spec_ai_impl_${node.id}">${renderSpecAiImplInner(node)}</div>
        </div>

        <div class="spec-section-code">
          <div class="pillar-header"><span class="pillar-badge">💻 Editable Code (Safe Local Copy)</span><span id="code_sync_status_${node.id}" style="font-size:0.66rem;color:var(--text-muted);"></span></div>
          <textarea id="edit_code_${node.id}" class="live-code-editor" spellcheck="false" placeholder="Paste or edit function implementation here..." oninput="updateNodeCodeSilent('${node.id}', this.value)">${escapeHtml(node.ai_layer.code_snippet || '')}</textarea>
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
            <button onclick="syncEditedCode('${node.id}')" style="padding:4px 10px;font-size:0.72rem;">💾 Save &amp; Re-Analyze Code</button>
            <span style="font-size:0.65rem;color:var(--text-muted);">Never overwrites original source files</span>
          </div>
        </div>

        <div class="spec-section-sandbox">
          <div class="pillar-header">
            <span class="pillar-badge">🧪 Isolated Test Runner (${escapeHtml(node.verify_emotion.status)} · retries=${node.verify_emotion.retry_count}/3)</span>
            <button onclick="runZeroEgressSandboxForNode('${node.id}')" style="padding:2px 8px;font-size:0.66rem;background:var(--success);">▶ Run Test</button>
          </div>
          <div style="font-size:0.66rem;color:var(--text-muted);"><strong>Runtime:</strong> ${escapeHtml((node.env_lock || []).join(', '))} | <strong>Kind:</strong> ${escapeHtml(node.node_type)}</div>
          <label style="font-size:0.68rem;font-weight:700;">Test Rules (Locked Assertions):
            <textarea placeholder="One assertion per line, e.g. assert(typeof fn === 'function', 'fn exists')" style="width:100%;min-height:42px;margin-top:3px;padding:4px;font-size:0.69rem;font-family:monospace;border:1px solid var(--border-color);border-radius:4px;" onchange="updateLockedAssertions('${node.id}', this.value)">${escapeHtml((node.verify_emotion.locked_assertions || []).join('\n'))}</textarea>
          </label>
          ${node.verify_emotion.proof_output ? `<pre class="sandbox-proof-pre">${escapeHtml(node.verify_emotion.proof_output)}</pre>` : ''}
          ${(node.verify_emotion.receipts_ledger || []).length ? `<div style="font-size:0.64rem;color:var(--text-muted);"><strong>History (${node.verify_emotion.receipts_ledger.length}):</strong> ${escapeHtml(node.verify_emotion.receipts_ledger.slice(-2).map(r => `[${r.ts.slice(11,19)} ${r.actor}:${r.trigger}]`).join(' · '))}</div>` : ''}
        </div>

        <div class="pillar-section">
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;font-size:0.7rem;">
            <label>Topic: <input type="text" value="${escapeHtml(node.ai_layer.room_cluster || '')}" style="padding:2px 5px;font-size:0.7rem;border:1px solid var(--border-color);border-radius:4px;width:130px;" onchange="updateNodeRoom('${node.id}', this.value.trim() || 'Unclustered')" /></label>
            <label>Status: <select onchange="updateNodeStatus('${node.id}', this.value)" style="padding:2px 4px;font-size:0.7rem;"><option value="healthy" ${node.ai_layer.status === 'healthy' ? 'selected' : ''}>healthy</option><option value="active_edit" ${node.ai_layer.status === 'active_edit' ? 'selected' : ''}>active_edit</option><option value="broken" ${node.ai_layer.status === 'broken' ? 'selected' : ''}>broken</option><option value="spec_conflict" ${node.ai_layer.status === 'spec_conflict' ? 'selected' : ''}>spec_conflict</option></select></label>
            <label>Urgency: <select onchange="updateNodeUrgency('${node.id}', this.value)" style="padding:2px 4px;font-size:0.7rem;"><option value="1" ${node.ai_layer.foreground_urgency === 1 ? 'selected' : ''}>1</option><option value="2" ${node.ai_layer.foreground_urgency === 2 ? 'selected' : ''}>2</option><option value="3" ${node.ai_layer.foreground_urgency === 3 ? 'selected' : ''}>3 🔥</option></select></label>
            <label style="display:inline-flex;align-items:center;gap:3px;cursor:pointer;"><input type="checkbox" ${node.human_layer.manual_override_lock ? 'checked' : ''} onchange="toggleLock('${node.id}', this.checked)" /> 🔒 Pin</label>
          </div>
        </div>

        <div class="rooms-mermaid-box">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
            <strong style="font-size:0.71rem;">📐 Project State Spec (Mermaid → Web Blueprint)</strong>
            <span style="font-size:0.65rem;color:var(--text-muted);">Node State: <code>${escapeHtml(node.lifecycle_state || 'RAW_INTAKE')}</code> [${escapeHtml(node.sub_state || 'CHECKING')}]</span>
          </div>
          <textarea id="rooms_mermaid_editor" spellcheck="false" oninput="onProjectMermaidSpecInput(this.value)">${escapeHtml(typeof getProjectMermaidSpec === 'function' ? getProjectMermaidSpec(node.project_id) : '')}</textarea>
          ${(node.state_trace && node.state_trace.length) ? `<div style="font-size:0.64rem;color:var(--text-muted);"><strong>State Trace:</strong> ${escapeHtml(node.state_trace.slice(-3).map(t => `${t.from}->${t.to}(${t.trigger}${t.drift ? ':DRIFT' : ''})`).join(' · '))}</div>` : ''}
        </div>
      </div>
    </details>
  </div>`;
}

function buildNodeInspectorHtml(node, mode) {
  return buildRoomsWikiHtml(node);
}
function approveAndSpawnNode(nodeId) {
  const parent = state.nodes.find(n => n.id === nodeId);
  if (!parent) return;
  ensureV32NodeFields(parent);
  const fix = (parent.suggested_fix || '').trim();
  if (!fix) return;

  const prevSnapshot = JSON.parse(JSON.stringify({
    summary: parent.human_layer?.summary || '',
    raw_notes: parent.human_layer?.raw_notes || '',
    human_notes: parent.human_notes || '',
    edges: (parent.ai_layer && parent.ai_layer.edges) ? [...parent.ai_layer.edges] : [],
    suggested_fix: fix,
    last_user_prompt: (parent.chat_history || []).slice().reverse().find(m => m.role === 'user')?.text || ''
  }));

  const newId = 'node-spawn-' + Math.random().toString(36).substring(2, 9);
  const pos = computeNonOverlappingPos(state.nodes, parent.ai_layer?.room_cluster || 'Unclustered');
  const childTitle = synthesizeIdeaTitle(fix);
  const childNode = {
    id: newId,
    node_id: newId,
    project_id: parent.project_id || state.active_project_id,
    node_type: (parent.ai_layer && parent.ai_layer.code_snippet) ? 'code_unit' : 'note',
    raw_parent_id: parent.id,
    inputs_from: [parent.id],
    origin_source: 'ai_gnosis_split',
    is_newly_spawned: true,
    type: 'task',
    room_cluster: parent.ai_layer?.room_cluster || 'Unclustered',
    human_notes: `✅ Approved Rule: ${fix}`,
    ai_explanation: fix,
    question: '',
    resolved: true,
    human_layer: { summary: childTitle, raw_notes: fix, spatial_pos: pos, manual_override_lock: false },
    ai_layer: {
      room_cluster: parent.ai_layer?.room_cluster || 'Unclustered',
      source_pointer: `Spawned from ${humanizeSymbolName(parent.human_layer?.summary || parent.id)}`,
      status: 'healthy',
      foreground_urgency: 1,
      helper_notes: fix,
      edges: []
    }
  };
  ensureV32NodeFields(childNode);
  childNode.cognitive.human_intent_notes = [`✅ Approved Rule: ${fix}`];
  state.nodes.push(childNode);

  parent.ai_layer.edges = Array.from(new Set([...(parent.ai_layer.edges || []), newId]));
  if (!parent.topology.outputs_to.includes(newId)) parent.topology.outputs_to.push(newId);
  parent.last_split_undo = { spawned_ids: [newId], prev_parent_snapshot: prevSnapshot };
  parent.suggested_fix = '';
  // V3.6 / Phase 18: Resolve the answered parent node & clear its urgency immediately
  const ruleEntry = `✅ Approved Rule: ${fix}`;
  parent.human_notes = parent.human_notes ? `${parent.human_notes.trim()}\n${ruleEntry}` : ruleEntry;
  parent.tri_modal.human_text = parent.human_notes;
  parent.cognitive.human_intent_notes = parent.human_notes.split(/\n+/).filter(Boolean);
  parent.resolved = true;
  parent.question_answered = true;
  parent.proposed_resolved = false;
  parent.human_focus_override = false;
  parent.verify_emotion.status = 'PASS';
  parent.ai_layer.status = 'healthy';
  parent.question = '';
  parent.active_question = '';
  parent.cognitive.active_question = '';
  if (!Array.isArray(parent.chat_history)) parent.chat_history = [];
  parent.chat_history.push({ role: 'ai', text: `✅ Approved & Resolved "${humanizeSymbolName(parent.human_layer?.summary || parent.id)}"; Spawned "${childTitle}": ${fix}`, pseudocode: '', staged_fix: '' });
  if (typeof syncNodeTriModalLogic === 'function') syncNodeTriModalLogic(parent);
  if (typeof resolveCoThoughtPause === 'function') {
    resolveCoThoughtPause(parent, fix, 'approve_and_spawn');
  } else if (typeof transitionNodeState === 'function') {
    transitionNodeState(parent, 'VERIFIED_DONE', 'approve_and_spawn');
  }
  computeLiveUrgency(parent);
  computeLiveUrgency(childNode);
  touchNodeSyncMeta(parent, 'human_zone_input');
  if (typeof recomputeDynamicRisks === 'function') recomputeDynamicRisks(parent);
  if (typeof syncKbOnApproveOrResolve === 'function') {
    syncKbOnApproveOrResolve([parent, childNode], 'approve_and_spawn', { skipRender: true });
  }
  syncState();
  renderAll();
}

function undoLastSplit(nodeId) {
  const parent = state.nodes.find(n => n.id === nodeId);
  if (!parent || !parent.last_split_undo) return;
  const { spawned_ids = [], prev_parent_snapshot } = parent.last_split_undo;
  const dropSet = new Set(spawned_ids);
  state.nodes = state.nodes.filter(n => !dropSet.has(n.id));
  if (prev_parent_snapshot) {
    parent.human_layer = parent.human_layer || {};
    parent.human_layer.summary = prev_parent_snapshot.summary;
    parent.human_layer.raw_notes = prev_parent_snapshot.raw_notes;
    parent.human_notes = prev_parent_snapshot.human_notes;
    parent.ai_layer.edges = (prev_parent_snapshot.edges || []).filter(eid => !dropSet.has(eid));
    parent.suggested_fix = prev_parent_snapshot.suggested_fix || '';
    const inputEl = document.getElementById('zone_chat_input');
    if (inputEl && prev_parent_snapshot.last_user_prompt) {
      inputEl.value = prev_parent_snapshot.last_user_prompt;
      autoResizeChatInput(inputEl);
    }
  }
  parent.manual_split_lock = true; // Emerged mobile rule: undo-protected against auto re-split
  delete parent.last_split_undo;
  syncState();
  renderAll();
}

function updateActiveCardFromFix(nodeId) {
  applySuggestedFix(nodeId);
}

function dismissStagedFix(nodeId) {
  const node = state.nodes.find(n => n.id === nodeId);
  if (!node) return;
  node.suggested_fix = '';
  syncState();
  renderPinnedZoneCard();
}

function setLayer2StatusFilter(mode) {
  state.layer2_status_filter = mode || 'all';
  state.zone_urgent_only = (mode === 'urgent');
  renderRoomsTabs();
  renderRoomsQueueList();
}

function renderChatBubblesHtml(messages = []) {
  const batchByIndex = new Map((state.active_split_batch || []).map(b => [b.stagedId, b]));
  const jargon = typeof getJargonLevel === 'function' ? getJargonLevel() : 'plain_english';
  return (messages || []).map(msg => {
    const cls = msg.role === 'user' ? 'user' : 'ai';
    const preflightSummary = jargon === 'plain_english'
      ? `🔍 Checked ${msg.preflight?.rulesCount || 0} rules &amp; ${msg.preflight?.relatedNodes?.length || 0} direct links`
      : `🔍 Checked ${msg.preflight?.rulesCount || 0} rules &amp; ${msg.preflight?.relatedNodes?.length || 0} 1-hop connectors`;
    const preflightPill = (cls === 'ai' && msg.preflight)
      ? `<details class="preflight-pill" style="margin-bottom:4px;font-size:0.65rem;color:var(--text-muted);"><summary style="cursor:pointer;font-weight:700;">${preflightSummary}</summary><div style="padding:4px 0;">Matched rules: ${escapeHtml((msg.preflight.matchedRules || []).join('; ') || 'None')}<br/>Links: ${escapeHtml((msg.preflight.relatedNodes || []).join(', ') || 'None')}</div></details>`
      : '';
    const pseudo = msg.pseudocode
      ? (jargon === 'tech_talk'
          ? `<details open class="code-drawer" style="margin-top:4px;font-size:0.68rem;"><summary style="cursor:pointer;font-weight:700;">💻 Code &amp; Formal Logic</summary><pre>${escapeHtml(msg.pseudocode)}</pre></details>`
          : `<details class="code-drawer" style="margin-top:4px;font-size:0.66rem;color:var(--text-muted);"><summary style="cursor:pointer;font-weight:700;">🔍 View Code / Logic</summary><pre>${escapeHtml(msg.pseudocode)}</pre></details>`)
      : '';
    const fixBox = msg.staged_fix ? `<div class="chat-staged-fix"><strong>💡 Proposed Solution:</strong> ${escapeHtml(msg.staged_fix)}</div>` : '';
    const imgsHtml = (msg.images && msg.images.length)
      ? `<div class="chat-bubble-images">${msg.images.map(src => `<img src="${src}" alt="screenshot" />`).join('')}</div>`
      : '';
    const filesHtml = (msg.files && msg.files.length)
      ? `<div style="margin-top:4px;font-size:0.65rem;opacity:0.85;">📎 ${msg.files.map(f => escapeHtml(f)).join(', ')}</div>`
      : '';
    let splitBatchHtml = '';
    if (Array.isArray(msg.split_batch) && msg.split_batch.length) {
      const pendingCount = msg.split_batch.filter(b => (batchByIndex.get(b.stagedId)?.status || b.status) === 'pending').length;
      const itemsHtml = msg.split_batch.map(b => {
        const live = batchByIndex.get(b.stagedId) || b;
        const st = live.status || 'pending';
        const statusCls = st === 'approved' ? 'is-approved' : (st === 'declined' ? 'is-declined' : '');
        const actionsHtml = st === 'pending'
          ? `<div style="display:flex;gap:4px;flex-shrink:0;">
              <button type="button" onclick="approveSplitBatchItem(${b.index})" style="padding:2px 7px;font-size:0.63rem;background:#15803D;">✓ Approve</button>
              <button type="button" onclick="declineSplitBatchItem(${b.index})" style="padding:2px 7px;font-size:0.63rem;background:#DC2626;">✗ Decline</button>
            </div>`
          : `<span style="font-size:0.62rem;font-weight:700;color:${st === 'approved' ? '#15803D' : '#64748B'};">${st === 'approved' ? '✓ Approved' : '✗ Declined'}</span>`;
        const conflictCls = b.conflict_reason ? ' has-contradiction' : '';
        const conflictBadge = b.conflict_reason ? `<span class="contradiction-badge">⚠️ CONTRADICTION</span>` : '';
        const conflictBox = b.conflict_reason ? `<div class="contradiction-reason-box">${escapeHtml(b.conflict_reason)}</div>` : '';
        return `<div class="chat-split-item ${statusCls}${conflictCls}">
          <div class="chat-split-item-head">
            <strong style="font-size:0.7rem;">${b.index}. ${escapeHtml(b.summary)} ${conflictBadge}</strong>
            ${actionsHtml}
          </div>
          <div style="font-size:0.66rem;color:var(--text-muted);">${escapeHtml(b.raw_notes)}</div>
          ${conflictBox}
        </div>`;
      }).join('');
      const approveAllBtn = pendingCount > 1
        ? `<div style="display:flex;justify-content:flex-end;margin-top:4px;"><button type="button" onclick="approveAllSplitBatchItems()" style="padding:2px 8px;font-size:0.64rem;background:#15803D;">✓ Approve All (${pendingCount})</button></div>`
        : '';
      splitBatchHtml = `<div class="chat-split-list">${itemsHtml}${approveAllBtn}</div>`;
    }
    const dedupMatchHtml = msg.dedup_match
      ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;">
          <button type="button" onclick="selectFocus('${escapeHtml(msg.dedup_match.nodeId)}')" style="padding:3px 8px;font-size:0.66rem;background:#2563EB;">🔗 Open Node: ${escapeHtml(msg.dedup_match.title)}</button>
          <button type="button" class="secondary" onclick="forceSpawnBypassDedup('${escapeHtml(msg.dedup_match.query)}')" style="padding:3px 8px;font-size:0.66rem;">➕ Force New Node</button>
        </div>`
      : '';
    const formattedText = escapeHtml(sanitizeAiChatText(msg.text || '')).replace(/\n/g, '<br/>');
    return `<div class="chat-bubble ${cls}">${preflightPill}${formattedText}${dedupMatchHtml}${imgsHtml}${filesHtml}${splitBatchHtml}${pseudo}${fixBox}</div>`;
  }).join('');
}

function markZoneQuestionAnswered(nodeId) {
  const node = state.nodes.find(n => n.id === nodeId);
  if (!node) return;
  ensureV32NodeFields(node);
  if (typeof syncNodeTriModalLogic === 'function') syncNodeTriModalLogic(node, { foldLatestChat: true });
  if (typeof recomputeDynamicRisks === 'function') recomputeDynamicRisks(node);
  if (Array.isArray(node.projected_issues) && node.projected_issues.length) {
    node.resolved_issues = Array.from(new Set([...(node.resolved_issues || []), ...node.projected_issues]));
    node.projected_issues = [];
  }
  node.resolved = true;
  node.question_answered = true;
  node.proposed_resolved = false;
  node.human_focus_override = false;
  node.question = '';
  node.active_question = '';
  if (node.cognitive) node.cognitive.active_question = '';
  node.verify_emotion.status = 'PASS';
  node.ai_layer.status = 'healthy';
  if (typeof resolveCoThoughtPause === 'function') {
    resolveCoThoughtPause(node, '', 'zone_question_answered');
  } else if (typeof transitionNodeState === 'function') {
    transitionNodeState(node, 'VERIFIED_DONE', 'zone_question_answered');
  }
  computeLiveUrgency(node);
  evaluatePredictiveBlindSpots();
  touchNodeSyncMeta(node, 'human_zone_input');
  if (typeof syncKbOnApproveOrResolve === 'function') {
    syncKbOnApproveOrResolve(node, 'question_answered', { skipRender: true });
  }
  syncState();
  renderAll();
}

// PILLAR 1: V3.3.4 Compact Header + 1-Line Connectors + Full-Height Chat Stream
function renderPinnedZoneCard() {
  const container = document.getElementById('zone_pinned_container');
  const approveBtn = document.getElementById('btn_zone_approve_fix');
  const chatSection = document.getElementById('zone_ai_chat');
  if (!container) return;

  if (chatSection) chatSection.style.display = 'flex';
  const projNodes = getProjectNodes();
  const nextTopic = typeof getRecommendedNextTopic === 'function' ? getRecommendedNextTopic() : null;
  const nextTopicBannerHtml = nextTopic ? `<div style="background:#EFF6FF;border:1px solid #93C5FD;border-left:4px solid #2563EB;border-radius:7px;padding:6px 9px;font-size:0.7rem;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;flex-shrink:0;">
    <div style="min-width:0;flex:1;"><strong>🧭 Next Topic to Tackle:</strong> ${escapeHtml(nextTopic.title)}${nextTopic.room ? ` <span style="color:#475569;">(${escapeHtml(nextTopic.room.goal_title)} · ⚡${nextTopic.roomUrg}/10)</span>` : ''}<div style="font-size:0.66rem;color:#1E3A8A;margin-top:1px;">${escapeHtml(nextTopic.reason)}</div></div>
    <div style="display:flex;gap:4px;flex-shrink:0;">
      ${nextTopic.node ? `<button type="button" onclick="bindZoneTempFocus('${nextTopic.node.id}', { reason: 'Tackling recommended next topic' })" style="padding:2px 8px;font-size:0.64rem;background:#2563EB;color:#fff;font-weight:700;">🎯 Tackle Now</button>` : ''}
      ${nextTopic.node ? `<button type="button" class="secondary" onclick="skipUrgentNode('${nextTopic.node.id}')" style="padding:2px 7px;font-size:0.64rem;">⏭️ Next</button>` : ''}
    </div>
  </div>` : '';
  const pinnedNode = (typeof getZoneTempFocusNode === 'function' ? getZoneTempFocusNode() : null) || getActiveFocusNode();
  if (!pinnedNode) {
    const pickListHtml = projNodes.slice(0, 4).map(n =>
      `<button type="button" class="secondary" onclick="selectFocus('${n.id}')" style="padding:1px 6px;font-size:0.63rem;white-space:nowrap;">🎯 ${escapeHtml(humanizeSymbolName(n.human_layer?.summary || n.id))}</button>`
    ).join(' ');
    const globalBubbles = renderChatBubblesHtml(state.zone_global_chat || []);
    const emptyHint = !globalBubbles
      ? `<div class="chat-bubble ai">Paste multi-point notes below to split into numbered 1..N candidates, or pick a Focus Node above.</div>`
      : '';
    container.innerHTML = `
      ${nextTopicBannerHtml}
      <div class="zone-compact-pill">
        <div class="zone-human-title" style="font-size:0.74rem;">🎯 Focus: None</div>
        <button type="button" onclick="createFocusNodeFromPasteOrPrompt()" style="padding:2px 7px;font-size:0.64rem;background:#059669;flex-shrink:0;">➕ New Focus</button>
      </div>
      <div class="zone-connectors-bar">
        <strong style="color:var(--text-muted);flex-shrink:0;">Pick:</strong>
        ${pickListHtml || `<span style="color:var(--text-muted);">No cards yet — paste notes below</span>`}
      </div>
      <div id="zone_chat_history_scroll" class="zone-chat-history">
        ${globalBubbles || emptyHint}
      </div>
    `;
    const scroller = document.getElementById('zone_chat_history_scroll');
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
    if (approveBtn) approveBtn.style.display = 'none';
    return;
  }
  ensureV32NodeFields(pinnedNode);
  state.zone_pinned_id = pinnedNode.id;
  const jargon = typeof getJargonLevel === 'function' ? getJargonLevel() : 'plain_english';
  const isPlainEnglish = jargon === 'plain_english';

  const humanTitle = humanizeSymbolName(pinnedNode.human_layer.summary);
  const purpose = sanitizeAiChatText(pinnedNode.ai_explanation || pinnedNode.human_layer.raw_notes || 'Chat below to update plain-English summary.');
  const oneHopNeighbors = getOneHopNeighbors(pinnedNode);
  const connNames = oneHopNeighbors.map(t => humanizeSymbolName(t.human_layer.summary)).slice(0, 6);
  const connExpanded = !!state.zone_connectors_expanded;
  const visibleNeighbors = connExpanded ? oneHopNeighbors : oneHopNeighbors.slice(0, 2);
  const hiddenCount = Math.max(0, oneHopNeighbors.length - visibleNeighbors.length);
  const selectedIdsSet = new Set((state.selected_focus_ids || []).filter(Boolean));
  const connectorPillsHtml = visibleNeighbors.length
    ? visibleNeighbors.map(t => {
        const flag = (!isPlainEnglish && t.ai_layer?.connector_alert) ? ' ⚠️' : '';
        const inMulti = selectedIdsSet.has(t.id);
        const multiBtn = (!isPlainEnglish || selectedIdsSet.size > 1)
          ? `<button type="button" class="secondary" onclick="event.stopPropagation(); toggleMultiFocusNode('${t.id}')" style="padding:1px 4px;font-size:0.6rem;${inMulti ? 'background:#4F46E5;color:#fff;' : ''}" title="${inMulti ? 'Remove from multi-focus' : 'Add to multi-focus'}">${inMulti ? '✓' : '+'}</button>`
          : '';
        return `<span style="display:inline-flex;align-items:center;gap:2px;"><button type="button" class="secondary" onclick="bindZoneTempFocus('${t.id}', { reason: 'Switched Zone chat to linked card' })" style="padding:1px 6px;font-size:0.62rem;white-space:nowrap;" title="1-hop connected node (${escapeHtml(t.ai_layer?.room_cluster || 'General')})">🔗 ${escapeHtml(humanizeSymbolName(t.human_layer.summary))}${flag}</button>${multiBtn}</span>`;
      }).join(' ')
    : `<span style="color:var(--text-muted);">None</span>`;
  const expandConnBtn = (oneHopNeighbors.length > 2)
    ? `<button type="button" class="secondary" onclick="toggleZoneConnectorsExpanded()" style="padding:1px 5px;font-size:0.6rem;margin-left:auto;flex-shrink:0;">${connExpanded ? '▴ Less' : `+${hiddenCount} ▾`}</button>`
    : '';
  const activeFlagHtml = (!isPlainEnglish && pinnedNode.ai_layer?.connector_alert)
    ? `<span style="background:#FEE2E2;color:#991B1B;border:1px solid #FCA5A5;padding:0 5px;border-radius:4px;font-size:0.6rem;font-weight:700;flex-shrink:0;">⚠️ Flag</span>`
    : '';
  const connectorsStripHtml = `<div class="zone-connectors-bar ${connExpanded ? 'expanded' : ''}">
    <strong style="color:var(--text-muted);flex-shrink:0;">1-Hop (${oneHopNeighbors.length}):</strong>
    ${connectorPillsHtml}
    ${activeFlagHtml}
    ${expandConnBtn}
  </div>`;
  const techFooter = `${pinnedNode.human_layer.summary} · ${pinnedNode.project_id} · ${pinnedNode.ai_layer.source_pointer || 'Local Note'}${connNames.length ? ' · Links: ' + connNames.join(', ') : ''}`;

  const similarDupes = typeof findSimilarNodesForConsolidation === 'function' ? findSimilarNodesForConsolidation(pinnedNode) : [];
  const consolidationHtml = similarDupes.length >= 1
    ? `<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;background:#EFF6FF;border:1px solid #BFDBFE;color:#1E3A8A;border-radius:6px;padding:4px 8px;font-size:0.68rem;margin-top:4px;"><span>📚 ${similarDupes.length} overlapping note(s) found</span><button type="button" onclick="mergeAndArchiveDuplicates('${pinnedNode.id}')" style="padding:2px 7px;font-size:0.66rem;background:#2563EB;">✓ Merge & Archive Duplicates</button></div>`
    : '';

  if (!Array.isArray(pinnedNode.chat_history)) pinnedNode.chat_history = [];
  if (pinnedNode.chat_history.length === 0) {
    const savedRules = ((pinnedNode.cognitive && pinnedNode.cognitive.human_intent_notes) || [])
      .filter(l => /^(•|✅\s*Approved)/i.test(String(l || '').trim()));
    const lastPrompt = pinnedNode.last_split_undo?.prev_parent_snapshot?.last_user_prompt;
    if (savedRules.length > 0 || lastPrompt) {
      if (lastPrompt) {
        pinnedNode.chat_history.push({ role: 'user', text: lastPrompt, images: [], files: [] });
      }
      pinnedNode.chat_history.push({
        role: 'ai',
        text: `📜 Restored Conversation & Approved Decisions (${savedRules.length}):\n` + savedRules.slice(-8).join('\n'),
        pseudocode: pinnedNode.pseudocode || '',
        staged_fix: ''
      });
    }
  }

  const bubblesHtml = renderChatBubblesHtml(pinnedNode.chat_history || []);

  const undoPillHtml = pinnedNode.last_split_undo
    ? `<button type="button" onclick="undoLastSplit('${pinnedNode.id}')" style="margin-top:4px;padding:2px 8px;font-size:0.66rem;background:#FEF3C7;color:#92400E;border:1px solid #F59E0B;border-radius:12px;font-weight:700;cursor:pointer;">↩ Undo Split (Revert to 1 Card)</button>`
    : '';

  const stagedFixPanelHtml = (pinnedNode.suggested_fix && pinnedNode.suggested_fix.trim())
    ? `<div style="margin-top:6px;background:#F0FDF4;border:1px solid #86EFAC;border-radius:6px;padding:7px 9px;font-size:0.72rem;display:flex;flex-direction:column;gap:4px;">
        <div><strong>❓ Question:</strong> ${escapeHtml(pinnedNode.question || 'Confirm architectural decision')}</div>
        <div><strong>💡 Proposed Solution:</strong> ${escapeHtml(pinnedNode.suggested_fix)} <span style="opacity:0.7;">(Room: ${escapeHtml(pinnedNode.ai_layer.room_cluster || 'Unclustered')})</span></div>
        <div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:2px;">
          <button type="button" onclick="approveAndSpawnNode('${pinnedNode.id}')" style="padding:3px 8px;font-size:0.67rem;background:#15803D;">✅ Approve & Spawn Node</button>
          <button type="button" class="secondary" onclick="updateActiveCardFromFix('${pinnedNode.id}')" style="padding:3px 8px;font-size:0.67rem;">✏️ Update Active Card</button>
          <button type="button" class="secondary" onclick="dismissStagedFix('${pinnedNode.id}')" style="padding:3px 7px;font-size:0.67rem;">✕ Dismiss</button>
        </div>
      </div>`
    : '';

  const detailsExpanded = !!state.zone_details_expanded;
  const detailsDrawerHtml = detailsExpanded
    ? `<div class="zone-details-drawer">
        <div class="zone-purpose">${escapeHtml(purpose)}</div>
        <div class="zone-tech-footer">${escapeHtml(techFooter)}</div>
        ${consolidationHtml}
      </div>`
    : '';

  const rawQText = (pinnedNode.question || pinnedNode.cognitive?.active_question || '').trim();
  const activeQText = (typeof getJargonLevel === 'function' && getJargonLevel() === 'plain_english')
    ? plainEnglishifyText(rawQText)
    : rawQText;
  const proposeResolvedHtml = (pinnedNode.proposed_resolved && !pinnedNode.resolved)
    ? `<div id="zone_propose_resolved_bar" style="display:flex;justify-content:space-between;align-items:center;gap:8px;background:#F0FDF4;border:1px solid #86EFAC;color:#166534;border-radius:6px;padding:5px 9px;font-size:0.72rem;flex-shrink:0;">
        <span>✨ ${escapeHtml(pinnedNode.proposed_resolved_reason || 'Ready to mark this card resolved.')}</span>
        <button type="button" onclick="acceptProposedResolved('${pinnedNode.id}')" style="padding:3px 9px;font-size:0.66rem;background:#15803D;color:#fff;font-weight:700;flex-shrink:0;">✓ Mark Resolved?</button>
      </div>`
    : '';
  const zoneQuestionBarHtml = (pinnedNode.lean_locked || pinnedNode.sub_state === 'CO_THINKING_PAUSE')
    ? `<div id="zone_active_question_bar" class="co-thought-pause-banner" style="flex-shrink:0;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
          <span><strong>⏸️ CO_THINKING_PAUSE · 🔒 Lean Locked</strong></span>
          <div style="display:flex;gap:4px;">
            <button type="button" class="secondary" onclick="skipUrgentNode('${pinnedNode.id}')" style="padding:2px 7px;font-size:0.63rem;">⏭️ Skip / Next Urgent</button>
            <button type="button" onclick="markZoneQuestionAnswered('${pinnedNode.id}')" style="padding:2px 8px;font-size:0.64rem;background:#D97706;color:#fff;font-weight:700;">✓ Resolve &amp; Unlock Lean</button>
          </div>
        </div>
        ${activeQText ? `<div style="line-height:1.35;"><strong>❓ §9 Question:</strong> ${escapeHtml(activeQText)}</div>` : ''}
      </div>`
    : (activeQText && !pinnedNode.resolved)
      ? `<div id="zone_active_question_bar" style="display:flex;justify-content:space-between;align-items:center;gap:8px;background:#EFF6FF;border:1px solid #93C5FD;color:#1E3A8A;border-radius:6px;padding:6px 9px;font-size:0.73rem;flex-shrink:0;">
          <div style="flex:1;line-height:1.35;"><strong>❓ Active Question:</strong> ${escapeHtml(activeQText)}</div>
          <button type="button" class="secondary" onclick="skipUrgentNode('${pinnedNode.id}')" style="padding:3px 7px;font-size:0.64rem;flex-shrink:0;">⏭️ Skip / Next Urgent</button>
          <button type="button" onclick="markZoneQuestionAnswered('${pinnedNode.id}')" style="padding:3px 8px;font-size:0.65rem;background:#059669;color:#fff;font-weight:700;flex-shrink:0;">✓ Mark Answered</button>
        </div>`
      : `<div id="zone_active_question_bar" style="display:flex;justify-content:space-between;align-items:center;gap:8px;background:#ECFDF5;border:1px solid #A7F3D0;color:#065F46;border-radius:6px;padding:4px 9px;font-size:0.69rem;flex-shrink:0;">
          <span>✅ <strong>Question Answered / Resolved</strong></span>
          <button type="button" class="secondary" onclick="reopenCardFollowUp('${pinnedNode.id}')" style="padding:2px 7px;font-size:0.63rem;">❓ Ask Follow-Up</button>
        </div>`;

  const selectedMulti = typeof getSelectedFocusNodes === 'function' ? getSelectedFocusNodes() : [pinnedNode];
  const multiFocusStripHtml = selectedMulti.length > 1
    ? `<div class="multi-focus-pill-strip">
        <strong style="color:#312E81;">🎯 Multi-Focus (${selectedMulti.length}):</strong>
        ${selectedMulti.map(sn => `<span class="multi-focus-chip">${escapeHtml(humanizeSymbolName(sn.human_layer?.summary || sn.id))}<button type="button" onclick="toggleMultiFocusNode('${sn.id}')" style="border:none;background:transparent;color:#4338CA;font-weight:800;cursor:pointer;padding:0 2px;">✕</button></span>`).join('')}
        <button type="button" class="secondary" onclick="clearMultiFocusSelection()" style="margin-left:auto;padding:1px 6px;font-size:0.6rem;">Clear</button>
      </div>
      <div id="zone_batch_edit_box" class="multi-focus-batch-box">
        <div style="font-weight:800;color:#1E293B;">✏️ Batch Edit All ${selectedMulti.length} Selected Cards</div>
        <textarea id="zone_batch_note_input" rows="2" placeholder="Write a shared rule or note to apply to all ${selectedMulti.length} cards..." style="width:100%;padding:5px;font-size:0.72rem;border:1px solid var(--border-color);border-radius:4px;"></textarea>
        <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center;">
          <button type="button" onclick="applyBatchZoneEdit('append_note')" style="padding:3px 8px;font-size:0.65rem;background:#2563EB;">➕ Append Note to All</button>
          <button type="button" class="secondary" onclick="applyBatchZoneEdit('replace_note')" style="padding:3px 8px;font-size:0.65rem;">📝 Replace Notes</button>
          <button type="button" onclick="applyBatchZoneEdit('resolve_all')" style="padding:3px 8px;font-size:0.65rem;background:#15803D;">✓ Resolve All</button>
          <button type="button" class="secondary" onclick="applyBatchZoneEdit('link_together')" style="padding:3px 8px;font-size:0.65rem;">🔗 Link Together</button>
          <button type="button" class="secondary" onclick="applyBatchZoneEdit('defer_all')" style="padding:3px 8px;font-size:0.65rem;">⏸️ Defer All</button>
        </div>
        <div style="display:flex;gap:5px;align-items:center;">
          <input type="text" id="zone_batch_room_input" placeholder="Move all to room..." style="flex:1;padding:3px 6px;font-size:0.7rem;border:1px solid var(--border-color);border-radius:4px;" />
          <button type="button" class="secondary" onclick="applyBatchZoneEdit('move_room')" style="padding:3px 8px;font-size:0.65rem;">📁 Move Room</button>
        </div>
      </div>`
    : '';

  container.innerHTML = `
    ${nextTopicBannerHtml}
    <div class="zone-compact-pill">
      <div class="zone-human-title" title="${escapeHtml(humanTitle)} (${escapeHtml(pinnedNode.ai_layer.room_cluster || 'Unclustered')})">${selectedMulti.length > 1 ? `📌 ${selectedMulti.length} Cards Selected` : `📌 ${escapeHtml(humanTitle)}`}</div>
      <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
        ${renderEmotionBadgeHtml(pinnedNode)}
        <button type="button" class="secondary" onclick="toggleDeferNode('${pinnedNode.id}')" style="padding:2px 7px;font-size:0.65rem;" title="Defer for later (queue filter only; urgency unchanged)">${(pinnedNode.deferred || pinnedNode.skipped) ? '↩ Undefer' : '⏸️ Defer'}</button>
        <button type="button" class="secondary" onclick="toggleZoneDetailsDrawer()" style="padding:2px 7px;font-size:0.65rem;">${detailsExpanded ? '▴ Hide' : '▾ Details'}</button>
      </div>
    </div>
    ${multiFocusStripHtml}
    ${connectorsStripHtml}
    ${proposeResolvedHtml}
    ${zoneQuestionBarHtml}
    ${detailsDrawerHtml}
    <div id="zone_chat_history_scroll" class="zone-chat-history">
      ${bubblesHtml}
      ${undoPillHtml}
      ${stagedFixPanelHtml}
    </div>
  `;

  const scroller = document.getElementById('zone_chat_history_scroll');
  if (scroller) scroller.scrollTop = scroller.scrollHeight;

  if (approveBtn) {
    approveBtn.style.display = (pinnedNode.suggested_fix && pinnedNode.suggested_fix.trim()) ? 'inline-block' : 'none';
  }
}
// PILLAR 2: Mission Control Dropdown, 3 Status Tabs, and 2-Sentence Room/System Summary
function renderRoomsTabs() {
  const mode = state.layer2_status_filter || 'all';
  const urgentBtn = document.getElementById('btn_rooms_urgent');
  const newBtn = document.getElementById('btn_rooms_new');
  const allBtn = document.getElementById('btn_rooms_all');
  if (urgentBtn) urgentBtn.classList.toggle('active', mode === 'urgent');
  if (newBtn) newBtn.classList.toggle('active', mode === 'new');
  if (allBtn) allBtn.classList.toggle('active', mode === 'all');

  const projNodes = getProjectNodes();
  const rooms = Array.from(new Set(projNodes.map(n => n.ai_layer.room_cluster || 'Unclustered')));

  const archiveBtn = document.getElementById('btn_archive_resolved');
  if (archiveBtn) {
    const resolvedCount = projNodes.filter(n => computeLiveUrgency(n).score === 1 || n.resolved === true).length;
    archiveBtn.textContent = `🧹 Archive Resolved (${resolvedCount})`;
  }

  const dropdownEl = document.getElementById('rooms_dropdown');
  if (dropdownEl) {
    dropdownEl.innerHTML = [`<option value="ALL">All Rooms (${projNodes.length})</option>`, ...rooms.map(r => {
      const cnt = projNodes.filter(n => (n.ai_layer.room_cluster || 'Unclustered') === r).length;
      return `<option value="${escapeHtml(r)}">${escapeHtml(r)} (${cnt})</option>`;
    })].join('');
    dropdownEl.value = rooms.includes(state.zone_room_filter) ? state.zone_room_filter : 'ALL';
  }

  const summaryEl = document.getElementById('rooms_summary_box');
  if (summaryEl) {
    const scopeNodes = state.zone_room_filter === 'ALL'
      ? projNodes
      : projNodes.filter(n => (n.ai_layer.room_cluster || 'Unclustered') === state.zone_room_filter);
    const highCount = scopeNodes.filter(n => getEmotionState(n).score >= 7).length;
    const newCount = scopeNodes.filter(n => n.is_newly_spawned).length;
    const scopeName = state.zone_room_filter === 'ALL' ? (state.active_project_id || 'Project') : state.zone_room_filter;
    summaryEl.innerHTML = `<strong>${escapeHtml(scopeName)}:</strong> Contains ${scopeNodes.length} card(s) covering ${rooms.length} room(s). ${highCount ? `🔴 ${highCount} need attention` : '🟢 All cards healthy'}${newCount ? ` · ✨ ${newCount} newly spawned` : ''}.`;
  }
}

// PILLAR 2 / WIKI-LOGIC: Living Spec Profile View for active_focus (zero-destruction guard for active editor)
function renderRoomsWikiCard() {
  const roomsWikiEl = document.getElementById('rooms_wiki_container');
  const wikiLogicEl = document.getElementById('wiki_logic_container');
  const isWikiTab = (state.view_mode === 'wiki' || state.activeView === 'wiki');
  const targetEl = isWikiTab ? (wikiLogicEl || roomsWikiEl) : (roomsWikiEl || wikiLogicEl);
  const otherEl = isWikiTab ? roomsWikiEl : wikiLogicEl;
  if (otherEl && otherEl !== targetEl) otherEl.innerHTML = '';
  if (!targetEl) return;

  const projNodes = getProjectNodes();
  const focusedNode = projNodes.find(n => n.id === state.active_focus) || projNodes[0];
  if (!focusedNode) {
    targetEl.innerHTML = `<div style="color:var(--text-muted);font-size:0.75rem;">No nodes in "${escapeHtml(state.active_project_id)}". Click "🔍 Scan Project" or "+ New Card".</div>`;
    return;
  }
  if (document.activeElement && targetEl.contains(document.activeElement) && targetEl.querySelector(`#edit_code_${focusedNode.id}`)) {
    const emEl = document.getElementById(`spec_emotion_${focusedNode.id}`);
    if (emEl) emEl.innerHTML = renderEmotionBadgeHtml(focusedNode);
    return;
  }
  targetEl.innerHTML = buildRoomsWikiHtml(focusedNode);
}

// PILLAR 2: Global / Room-Scoped Search & Predictive Blind-Spot Directory
function getUrgencyColorTierClass(node) {
  const em = getEmotionState(node);
  if (em.score >= 7 || (node && node.ai_layer && node.ai_layer.foreground_urgency === 3)) return 'urgency-tier-high';
  if (em.score >= 4 || (node && node.ai_layer && node.ai_layer.foreground_urgency === 2)) return 'urgency-tier-medium';
  return 'urgency-tier-low';
}

function buildEmotionSpiderBannerHtml(projNodes, activeFocusId) {
  const chain = state.docSpiderChain || { upNodes: [], focusNode: null, downNodes: [], directLogicalNodes: [] };
  const fNode = chain.focusNode || projNodes.find(n => n.id === activeFocusId) || null;
  if (!fNode) {
    return `<div id="emotion_spider_banner" class="emotion-spider-banner">
      <strong style="color:#5B21B6;">🕸️ Emotion &amp; Document Memory View</strong>
      <span style="font-size:0.67rem;color:var(--text-muted);">Tap any card below to highlight its document memory section &amp; direct logical chain. Non-direct cards are colored strictly by urgency (🔴 High · 🟡 Medium · ⚪ Low).</span>
    </div>`;
  }
  const ref = fNode.docMemoryRef || parseSourcePointerToDocRef(fNode);
  const upBtns = (chain.upNodes || []).map(u =>
    `<button type="button" class="secondary" onclick="setActiveFocusNode('${u.id}')" style="padding:2px 7px;font-size:0.65rem;">⬆️ Up: ${escapeHtml(humanizeSymbolName(u.human_layer.summary))}</button>`
  ).join(' ');
  const downBtns = (chain.downNodes || []).map(d =>
    `<button type="button" class="secondary" onclick="setActiveFocusNode('${d.id}')" style="padding:2px 7px;font-size:0.65rem;">⬇️ Down: ${escapeHtml(humanizeSymbolName(d.human_layer.summary))}</button>`
  ).join(' ');
  const logicBtns = (chain.directLogicalNodes || []).map(l =>
    `<button type="button" class="web-chip" onclick="setActiveFocusNode('${l.id}')" style="padding:2px 7px;font-size:0.65rem;">🔗 ${escapeHtml(humanizeSymbolName(l.human_layer.summary))}</button>`
  ).join(' ');
  return `<div id="emotion_spider_banner" class="emotion-spider-banner">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
      <strong style="color:#5B21B6;">🕸️ Document Memory Spider · ${escapeHtml(humanizeSymbolName(fNode.human_layer.summary))}</strong>
      <span class="doc-pointer-chip">${escapeHtml(ref.pointerLabel || ref.docId)}</span>
    </div>
    <div style="font-size:0.66rem;color:var(--text-muted);">Section: <strong>${escapeHtml(ref.sectionTitle || ref.sectionId)}</strong>${ref.startOffset !== null ? ` (offset ${ref.startOffset}–${ref.endOffset})` : ''}</div>
    <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center;">
      ${upBtns || '<span style="font-size:0.64rem;color:var(--text-muted);">⬆️ Top of doc</span>'}
      ${downBtns || '<span style="font-size:0.64rem;color:var(--text-muted);">⬇️ End of doc</span>'}
    </div>
    ${logicBtns ? `<div style="display:flex;gap:4px;flex-wrap:wrap;align-items:center;"><strong style="font-size:0.64rem;color:#0369A1;">Direct Logical:</strong>${logicBtns}</div>` : ''}
  </div>`;
}

function renderActiveGoalRoomPlaneHtml(activeRoom, projNodes) {
  if (!activeRoom) return '';
  const stats = activeRoom.room_urgency_stats || computeGoalRoomUrgencyStats(activeRoom, projNodes);
  const leanStatus = activeRoom.resolution_artifact?.lean_proof_check?.status || 'UNCHECKED';
  const spanStr = Array.isArray(activeRoom.span_3d) ? activeRoom.span_3d.map(r => `[${r[0]},${r[1]}]`).join('×') : '';
  const geoDesc = typeof translateSpan3DToGeometricExplanation === 'function' ? translateSpan3DToGeometricExplanation(activeRoom) : '';
  const roomMembers = projNodes.filter(n => (activeRoom.contained_node_ids || []).includes(n.id));
  const seqLinks = Array.isArray(activeRoom.in_room_logical_links) ? activeRoom.in_room_logical_links : [];
  const refs = [...(activeRoom.matched_code_refs || []).slice(0, 4).map(c => c.ref), ...(activeRoom.matched_tracker_refs || []).slice(0, 4).map(t => t.ref)];
  const safeTitle = escapeHtml(activeRoom.goal_title);
  return `<div class="room-2d-plane">
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;">
      <span style="font-size:0.7rem;font-weight:800;color:#1E3A8A;">📐 Room 2D Plane · ${safeTitle} (z:${activeRoom.layer_index ?? 0})</span>
      <div style="display:flex;gap:4px;align-items:center;flex-wrap:wrap;">
        ${spanStr ? `<span class="span-3d-chip" title="${escapeHtml(geoDesc)}">span_3d: ${escapeHtml(spanStr)}</span>` : ''}
        <span style="font-size:0.64rem;font-weight:700;color:${leanStatus === 'VERIFIED' ? '#15803D' : '#B45309'};">Lean: ${leanStatus}</span>
        <button type="button" onclick="runRoomEmotionAnalysis('${activeRoom.room_id}')" style="font-size:0.64rem;padding:2px 8px;background:#FFEDD5;color:#9A3412;border:1px solid #FDBA74;border-radius:5px;font-weight:700;">🔥 Room Emotion / Analysis</button>
        <button type="button" onclick="approveAndCommitFocusRoom('${activeRoom.room_id}')" style="font-size:0.64rem;padding:2px 8px;background:#059669;color:#fff;border:none;border-radius:5px;font-weight:700;">✅ Approve &amp; Commit</button>
      </div>
    </div>
    ${activeRoom.status === 'TEMP_FOCUS_ROOM' ? `<div style="display:flex;gap:4px;align-items:center;flex-wrap:wrap;">
      <input type="text" id="rename_temp_room_input_${activeRoom.room_id}" value="${safeTitle}" style="flex:1;min-width:140px;font-size:0.66rem;padding:2px 6px;border:1px solid #93C5FD;border-radius:4px;" />
      <button type="button" class="secondary" onclick="renameTempFocusRoomCluster('${activeRoom.room_id}', document.getElementById('rename_temp_room_input_${activeRoom.room_id}')?.value)" style="font-size:0.63rem;padding:2px 7px;">✏️ Rename Cluster</button>
    </div>` : ''}
    ${geoDesc ? `<div style="font-size:0.62rem;color:#334155;">${escapeHtml(geoDesc)}</div>` : ''}
    <div style="font-size:0.64rem;color:#475569;">Drivers: ${(stats.drivers || []).map(d => escapeHtml(d)).join(' · ')}</div>
    <div style="display:flex;flex-direction:column;gap:4px;">${roomMembers.map(m => `<div onclick="selectNode('${m.id}')" style="font-size:0.66rem;padding:4px 7px;background:#fff;border:1px solid #E2E8F0;border-radius:6px;cursor:pointer;display:flex;justify-content:space-between;gap:6px;"><span><strong>${escapeHtml(m.node_type || 'idea')}</strong> · ${escapeHtml((m.room_frames && m.room_frames[activeRoom.room_id]) || m.human_layer?.summary || m.id)}</span><span style="color:#64748B;">Lean:${escapeHtml(m.lean_check?.status || 'UNCHECKED')}</span></div>`).join('')}</div>
    ${seqLinks.length ? `<div style="font-size:0.63rem;color:#334155;">Order Links: ${seqLinks.map(l => `${escapeHtml(l.from_id.slice(-6))}→${escapeHtml(l.to_id.slice(-6))}`).join(' · ')}</div>` : ''}
    ${refs.length ? `<div style="font-size:0.63rem;color:#1E40AF;">Matched Refs: ${refs.map(r => escapeHtml(String(r))).join(', ')}</div>` : ''}
  </div>`;
}

function renderRoomsQueueList() {
  const queueEl = document.getElementById('rooms_queue_container');
  if (!queueEl) return;

  const isEmotionView = (state.activeView === 'emotion' || state.view_mode === 'emotion');
  const activeFocusId = state.activeFocusNodeId || state.active_focus || null;
  if (isEmotionView && activeFocusId && (!state.directLogicalIds || !state.directLogicalIds.length)) {
    computeFocusLogicalScope(activeFocusId);
  }
  const directLogicalSet = new Set(state.directLogicalIds || []);
  const directSectionSet = new Set(state.directLogicalSectionIds || []);

  const projNodes = getProjectNodes();
  const q = state.zone_search.trim().toLowerCase();
  const applyRoomFilter = !q || !state.rooms_search_all_rooms;
  const filteredQueue = projNodes
    .filter(n => !applyRoomFilter || state.zone_room_filter === 'ALL' || (n.ai_layer.room_cluster || 'Unclustered') === state.zone_room_filter)
    .filter(n => {
      if (state.layer2_status_filter === 'new') return !!(n.is_newly_spawned || n.origin_source === 'ai_gnosis_split');
      if (!isEmotionView && (state.layer2_status_filter === 'urgent' || state.zone_urgent_only)) {
        return !n.skipped && (getEmotionState(n).score >= 7 || n.urgencyKind === 'blocker' || ['broken', 'spec_conflict'].includes(n.ai_layer.status) || ['DEVICE_CONFLICT', 'ENV_BLOCKER'].includes(n.verify_emotion?.status));
      }
      return true;
    })
    .filter(n => {
      if (!q) return true;
      const hay = [
        humanizeSymbolName(n.human_layer.summary),
        n.human_layer.summary,
        n.question,
        n.ai_explanation,
        n.human_notes,
        n.human_layer.raw_notes,
        (n.projected_issues || []).join(' '),
        n.ai_layer.room_cluster,
        n.ai_layer.code_snippet,
        n.docMemoryRef && n.docMemoryRef.pointerLabel
      ].join(' ').toLowerCase();
      return hay.includes(q);
    })
    .sort((a, b) => {
      if (isEmotionView) {
        const aDirect = (a.id === activeFocusId ? 2 : (directLogicalSet.has(a.id) ? 1 : 0));
        const bDirect = (b.id === activeFocusId ? 2 : (directLogicalSet.has(b.id) ? 1 : 0));
        if (aDirect !== bDirect) return bDirect - aDirect;
      }
      const defA = (a.deferred || a.skipped) ? 1 : 0;
      const defB = (b.deferred || b.skipped) ? 1 : 0;
      if (defA !== defB) return defA - defB;
      const emA = getEmotionState(a);
      const emB = getEmotionState(b);
      if (emB.score !== emA.score) return emB.score - emA.score;
      const depthA = emA.dependencyDepth ?? ((a.ai_layer?.edges || []).length === 0 ? 0 : 1);
      const depthB = emB.dependencyDepth ?? ((b.ai_layer?.edges || []).length === 0 ? 0 : 1);
      if (depthA !== depthB) return depthA - depthB;
      return (emB.downstreamFanOut || 0) - (emA.downstreamFanOut || 0);
    });

  const spiderBannerHtml = isEmotionView ? buildEmotionSpiderBannerHtml(projNodes, activeFocusId) : '';
  const selectedMultiSet = new Set((state.selected_focus_ids || []).filter(Boolean));
  const renderQueueBar = (node) => {
    const em = getEmotionState(node);
    const conflictTag = node.verify_emotion?.status === 'DEVICE_CONFLICT' ? ' ⚡CONFLICT' : (node.verify_emotion?.status === 'ENV_BLOCKER' ? ' 🚧ENV' : '');
    const cycleTag = em.inCycle ? ' 🔁CYCLE' : '';
    const skipBadge = (em.deferred || em.skipped) ? ' <span class="urgency-skip-pill">DEFERRED</span>' : '';
    const refLabel = node.docMemoryRef && node.docMemoryRef.pointerLabel ? `<span class="doc-pointer-chip">${escapeHtml(node.docMemoryRef.pointerLabel)}</span>` : '';
    const isChecked = selectedMultiSet.has(node.id);
    const cbHtml = `<input type="checkbox" class="multi-focus-checkbox" ${isChecked ? 'checked' : ''} onclick="event.stopPropagation(); toggleMultiFocusNode('${node.id}')" title="Select for multi-card focus & batch edit" />`;

    if (isEmotionView) {
      const inDirectChain = node.id === activeFocusId || directLogicalSet.has(node.id) || (node.docMemoryRef && directSectionSet.has(node.docMemoryRef.sectionId));
      const emotionCls = inDirectChain ? 'emotion-direct-logical' : getUrgencyColorTierClass(node);
      const chainTag = node.id === activeFocusId ? '🎯 FOCUS ' : (inDirectChain ? '🕸️ LINKED ' : '');
      const badge = formatNodeOrRoomUrgencyBadge(node);
      return `<div class="collapsed-bar ${emotionCls} ${em.deferred ? 'is-skipped' : ''}" onclick="setActiveFocusNode('${node.id}', { shiftKey: event.shiftKey, inspectOnly: true, source: 'emotion' })"><div class="title" style="display:flex;align-items:center;gap:6px;">${cbHtml}<span>${chainTag}${em.icon}${cycleTag} ${escapeHtml(humanizeSymbolName(node.human_layer.summary))}${conflictTag}${skipBadge}</span></div><div class="meta">${refLabel}<span style="font-weight:700;">${escapeHtml(badge.text)}</span></div></div>`;
    }

    const isSel = (node.id === state.active_focus || isChecked) ? 'border-color: var(--accent-color); background: #EFF6FF;' : '';
    const leanLabel = node.lean_locked ? '🔒 Pause' : `Lean:${escapeHtml(node.lean_check?.status || 'UNCHECKED')}`;
    const typeLabel = escapeHtml(node.node_type || 'idea');
    return `<div class="collapsed-bar ${em.deferred ? 'is-skipped' : ''}" style="${isSel}" onclick="setActiveFocusNode('${node.id}', { shiftKey: event.shiftKey, inspectOnly: true, source: 'rooms' })"><div class="title" style="display:flex;align-items:center;gap:6px;">${cbHtml}<span>${em.icon}${cycleTag} ${escapeHtml(humanizeSymbolName(node.human_layer.summary))}${conflictTag}${skipBadge}</span></div><div class="meta"><span class="meta-pill" style="font-size:0.62rem;">${escapeHtml(node.ai_layer.room_cluster)}</span><span style="font-size:0.62rem;color:#475569;font-weight:700;">${typeLabel} · ${leanLabel}</span></div></div>`;
  };

  const activeQueue = !q && !isEmotionView ? filteredQueue.filter(n => !(n.resolved === true && /^pass$/i.test(n.verify_emotion?.status || ''))) : filteredQueue;
  const resolvedQueue = !q && !isEmotionView ? filteredQueue.filter(n => n.resolved === true && /^pass$/i.test(n.verify_emotion?.status || '')) : [];
  const barsHtml = activeQueue.map(renderQueueBar).join('');
  const resolvedDrawerHtml = resolvedQueue.length > 0
    ? `<details style="margin-top:8px;border:1px solid var(--border-color);border-radius:6px;padding:4px 6px;background:var(--panel-subtle);">
        <summary style="cursor:pointer;font-size:0.7rem;font-weight:700;color:#166534;">✅ Resolved &amp; Archived (${resolvedQueue.length})</summary>
        <div style="margin-top:5px;display:flex;flex-direction:column;gap:4px;">${resolvedQueue.map(renderQueueBar).join('')}</div>
      </details>`
    : '';

  const goalRooms = !isEmotionView ? (state.goal_rooms || []).filter(r => !r.project_id || r.project_id === state.active_project_id) : [];
  const activeRoom = !isEmotionView && typeof getActiveFocusRoom === 'function' ? getActiveFocusRoom() : null;
  const unalignedNodes = !isEmotionView ? projNodes.filter(n => n && n.unaligned_ambiguous_flag) : [];
  const goalRoomsHtml = (!isEmotionView && goalRooms.length) ? `
    <div style="margin-bottom:8px;display:flex;flex-direction:column;gap:6px;">
      <div style="font-size:0.71rem;font-weight:800;color:#1E3A8A;display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
        <span>🗂️ GOAL ROOMS (${goalRooms.length}) · z-Layers, 2D Plane &amp; Matched Refs</span>
        <div style="display:flex;gap:4px;flex-wrap:wrap;">
          <button type="button" class="secondary" onclick="reframeWholeGraphFromRawImmutable({ re_split: false }, state)" style="font-size:0.64rem;padding:2px 7px;background:#EFF6FF;color:#1D4ED8;border-color:#93C5FD;font-weight:700;">🔄 Re-Frame</button>
          ${activeRoom ? `<button type="button" class="secondary" onclick="exitTempFocusRoom()" style="font-size:0.64rem;padding:2px 7px;">↩ Exit Room</button>` : ''}
        </div>
      </div>
      ${goalRooms.map(rm => {
        const isFocusRm = activeRoom && activeRoom.room_id === rm.room_id;
        const stats = rm.room_urgency_stats || computeGoalRoomUrgencyStats(rm, projNodes);
        const roomUrg = Number(stats.urgency_score ?? stats.max_urgency ?? 1);
        const badgeBg = rm.status === 'APPROVED_COMMITTED' ? '#DCFCE7' : (rm.status === 'TEMP_FOCUS_ROOM' ? '#DBEAFE' : '#FEF3C7');
        const badgeFg = rm.status === 'APPROVED_COMMITTED' ? '#166534' : (rm.status === 'TEMP_FOCUS_ROOM' ? '#1E40AF' : '#92400E');
        const codeChips = (rm.matched_code_refs || []).slice(0, 4).map(c => `<span class="tag" style="font-size:0.6rem;background:#ECFDF5;color:#065F46;">💻 ${escapeHtml(c.ref)} (${Math.round((c.relevance_score || 0) * 100)}%)</span>`).join(' ');
        const trackerChips = (rm.matched_tracker_refs || []).slice(0, 4).map(t => `<span class="tag" style="font-size:0.6rem;background:#F5F3FF;color:#5B21B6;">🎫 ${escapeHtml(t.ref)} (${Math.round((t.relevance_score || 0) * 100)}%)</span>`).join(' ');
        const sharedChips = (rm.shared_node_ids || []).map(sid => {
          const sn = projNodes.find(n => n.id === sid);
          return sn ? `<span class="tag" style="font-size:0.6rem;background:#EDE9FE;color:#5B21B6;cursor:pointer;" onclick="event.stopPropagation();setActiveFocusNode('${sn.id}')">🔗 ${escapeHtml(humanizeSymbolName(sn.human_layer?.summary || sn.id))}</span>` : '';
        }).join(' ');
        return `<div style="border:${isFocusRm ? '2px solid #2563EB' : '1px solid var(--border-color)'};border-radius:8px;padding:8px;background:${isFocusRm ? '#EFF6FF' : 'var(--panel-bg)'};">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
            <strong style="font-size:0.77rem;">z:${rm.layer_index ?? 0} · ${isFocusRm ? '🎯 ' : ''}${escapeHtml(rm.goal_title)}</strong>
            <span style="display:inline-flex;gap:4px;align-items:center;">
              <span style="font-size:0.62rem;font-weight:800;color:${roomUrg >= 7 ? '#DC2626' : '#B45309'};">⚡${roomUrg}/10</span>
              <span style="font-size:0.6rem;font-weight:700;padding:2px 7px;border-radius:999px;background:${badgeBg};color:${badgeFg};">${escapeHtml(rm.status)}</span>
            </span>
          </div>
          <div style="font-size:0.68rem;color:var(--text-muted);margin-top:3px;">${(rm.contained_node_ids || []).length} contained · ${(rm.shared_node_ids || []).length} shared overlap</div>
          ${sharedChips ? `<div style="margin-top:4px;display:flex;gap:4px;flex-wrap:wrap;">${sharedChips}</div>` : ''}
          ${(codeChips || trackerChips) ? `<div style="margin-top:4px;display:flex;gap:4px;flex-wrap:wrap;">${codeChips} ${trackerChips}</div>` : ''}
          <div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:6px;">
            <button type="button" class="secondary" onclick="enterTempFocusRoom('${rm.room_id}')" style="padding:2px 8px;font-size:0.65rem;">🎯 Focus Room</button>
            <button type="button" class="secondary" onclick="runRoomEmotionAnalysis('${rm.room_id}')" style="padding:2px 8px;font-size:0.65rem;background:#FFEDD5;color:#9A3412;border-color:#FDBA74;">🔥 Room Emotion</button>
            ${rm.status !== 'APPROVED_COMMITTED' ? `<button type="button" onclick="approveAndCommitGoalRoom('${rm.room_id}')" style="padding:2px 8px;font-size:0.65rem;background:#15803D;color:#fff;font-weight:700;">✅ Approve &amp; Commit Goal Room</button>` : ''}
          </div>
        </div>`;
      }).join('')}
      ${renderActiveGoalRoomPlaneHtml(activeRoom, projNodes)}
      ${unalignedNodes.length ? `<div style="font-size:0.64rem;color:#92400E;background:#FEF3C7;border:1px solid #F59E0B;border-radius:6px;padding:4px 8px;">⚠️ Unaligned / Ambiguous (${unalignedNodes.length}, z:-1): ${unalignedNodes.map(u => escapeHtml(u.human_layer?.summary || u.id)).join(', ')}</div>` : ''}
    </div>` : '';

  const nextTopic = !isEmotionView && typeof getRecommendedNextTopic === 'function' ? getRecommendedNextTopic() : null;
  const nextTopicBarHtml = nextTopic ? `<div style="background:#EFF6FF;border:1px solid #93C5FD;border-left:4px solid #2563EB;border-radius:7px;padding:6px 9px;font-size:0.7rem;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
    <div style="min-width:0;flex:1;"><strong>🧭 Next Topic / Action:</strong> ${escapeHtml(nextTopic.title)}${nextTopic.room ? ` <span style="color:#475569;">(${escapeHtml(nextTopic.room.goal_title)} · ⚡${nextTopic.roomUrg}/10)</span>` : ''}<div style="font-size:0.66rem;color:#1E3A8A;margin-top:1px;">${escapeHtml(nextTopic.reason)}</div></div>
    <div style="display:flex;gap:4px;flex-shrink:0;">
      ${nextTopic.node ? `<button type="button" onclick="selectFocus('${nextTopic.node.id}')" style="padding:2px 8px;font-size:0.64rem;background:#2563EB;color:#fff;font-weight:700;">🎯 Tackle Now</button>` : ''}
      ${nextTopic.node ? `<button type="button" class="secondary" onclick="skipUrgentNode('${nextTopic.node.id}')" style="padding:2px 7px;font-size:0.64rem;">⏭️ Next</button>` : ''}
    </div>
  </div>` : '';

  const shownIdsJson = escapeHtml(JSON.stringify(activeQueue.map(n => n.id)));
  const multiCtrlHtml = `<span style="display:inline-flex;gap:4px;margin-left:auto;">
    <button type="button" class="secondary" onclick='selectMultiFocusIds(${shownIdsJson})' style="padding:1px 6px;font-size:0.6rem;">☑ Select Shown</button>
    ${selectedMultiSet.size > 1 ? `<button type="button" class="secondary" onclick="clearMultiFocusSelection()" style="padding:1px 6px;font-size:0.6rem;">✕ Clear (${selectedMultiSet.size})</button>` : ''}
  </span>`;
  queueEl.innerHTML = `${nextTopicBarHtml}${spiderBannerHtml}${goalRoomsHtml}<div style="display:flex;align-items:center;gap:6px;font-weight:bold;font-size:0.72rem;color:var(--text-muted);margin:4px 0;"><span>${isEmotionView ? 'EMOTION URGENCY &amp; LOGICAL CHAIN' : 'CONTAINED IDEAS &amp; ANALOGIES'} · ${escapeHtml(state.active_project_id)} (${activeQueue.length} active${resolvedQueue.length ? `, ${resolvedQueue.length} resolved` : ''})</span>${multiCtrlHtml}</div>` + barsHtml + resolvedDrawerHtml;
}
function computeFocusLogicalScope(nodeId) {
  const projNodes = getProjectNodes();
  const focusNode = nodeId ? projNodes.find(n => n.id === nodeId) : null;
  if (!focusNode) {
    state.directLogicalIds = [];
    state.directLogicalSectionIds = [];
    state.docSpiderChain = { upNodes: [], focusNode: null, downNodes: [], directLogicalNodes: [] };
    return new Set();
  }

  ensureV32NodeFields(focusNode);
  const byId = new Map(projNodes.map(n => [n.id, n]));
  const directSet = new Set([focusNode.id]);
  const sectionSet = new Set();
  if (focusNode.docMemoryRef && focusNode.docMemoryRef.sectionId) {
    sectionSet.add(focusNode.docMemoryRef.sectionId);
  }

  const directLogicalNodes = [];
  const upNodes = [];
  const downNodes = [];

  (Array.isArray(focusNode.logicalLinks) ? focusNode.logicalLinks : []).forEach(link => {
    if (!link || !link.targetId) return;
    const target = byId.get(link.targetId);
    if (!target || isDisjointLocked(focusNode.id, target.id)) return;
    directSet.add(target.id);
    if (target.docMemoryRef && target.docMemoryRef.sectionId) {
      sectionSet.add(target.docMemoryRef.sectionId);
    }
    if (link.kind === 'doc_section_up') upNodes.push(target);
    else if (link.kind === 'doc_section_down') downNodes.push(target);
    else directLogicalNodes.push(target);
  });

  // Also include 1-hop ai_layer.edges if logicalLinks wasn't populated yet
  (Array.isArray(focusNode.ai_layer && focusNode.ai_layer.edges) ? focusNode.ai_layer.edges : []).forEach(eid => {
    const target = byId.get(eid);
    if (!target || isDisjointLocked(focusNode.id, target.id)) return;
    if (!directSet.has(target.id)) {
      directSet.add(target.id);
      directLogicalNodes.push(target);
      if (target.docMemoryRef && target.docMemoryRef.sectionId) {
        sectionSet.add(target.docMemoryRef.sectionId);
      }
    }
  });

  state.directLogicalIds = Array.from(directSet);
  state.directLogicalSectionIds = Array.from(sectionSet);
  state.docSpiderChain = { upNodes, focusNode, downNodes, directLogicalNodes };
  return directSet;
}

function setActiveFocusNode(nodeId, opts = {}) {
  if (opts && opts.shiftKey && nodeId) {
    toggleMultiFocusNode(nodeId);
    return;
  }
  state.selected_focus_ids = nodeId ? [nodeId] : [];
  const prevId = state.activeFocusNodeId || state.active_focus || null;
  const mode = opts.mode || 'user_click';
  const reason = opts.reason || '';
  if (prevId !== nodeId) {
    state.lastFocusTransition = {
      fromId: prevId,
      toId: nodeId,
      reason,
      mode,
      timestamp: Date.now()
    };
  }
  const inspectOnly = Boolean(opts && (opts.inspectOnly || (['rooms', 'web', 'emotion'].includes(opts.source) && !opts.bindZoneFocus && (state.zone_temp_focus_id || state.zone_pinned_id))));
  state.active_focus = nodeId;
  state.activeFocusNodeId = nodeId;
  state.focusNodeId = nodeId;
  state.suggestedFocusNodeId = null;
  state.pendingFocusShiftPrompt = null;
  if (!inspectOnly && !state.zone_topic_locked) {
    if (nodeId) {
      enterFocus(nodeId, { ...opts, skipRender: true });
    } else {
      exitFocus({ keepActiveFocus: false, skipRender: true });
    }
  }
  const node = state.nodes.find(n => n.id === nodeId);
  if (node) {
    ensureV32NodeFields(node);
    indexDocumentMemorySections(state.nodes);
    autoOrganizeFocusNodeConnectors(node);
    node.last_focused_at = Date.now();
    node.focus_count = (node.focus_count || 0) + 1;
    if (!inspectOnly && state.grill_mode && typeof autoGrillNodeOnFocus === 'function') {
      autoGrillNodeOnFocus(node);
    }
    getEmotionState(node);
    computeFocusLogicalScope(nodeId);
    stepWebAiLayout('focus_changed', { skipRender: true });
    if (!inspectOnly) syncFocusContextState(node, { reason });
  } else {
    computeFocusLogicalScope(null);
    stepWebAiLayout('focus_changed', { skipRender: true, skipSync: true });
    if (!inspectOnly) syncFocusContextState(null, { reason });
  }
  if (!inspectOnly) {
    const nodeRoom = node && typeof getGoalRoomForNode === 'function' ? getGoalRoomForNode(node, state.active_project_id) : null;
    state.sticky_focus = {
      room_id: nodeRoom ? nodeRoom.room_id : (state.sticky_focus?.room_id || state.active_focus_room_id || null),
      node_id: nodeId || null
    };
    state.room_screen_lens = 'focus';
  }
  if (typeof scheduleRender === 'function') scheduleRender('set_active_focus');
  else {
    if (!inspectOnly) {
      if (typeof renderWhyHereBanner === 'function') renderWhyHereBanner();
      renderPinnedZoneCard();
    }
    renderRoomsWikiCard();
    renderRoomsQueueList();
    renderWebView();
    if (typeof renderEmotionView === 'function') renderEmotionView();
  }
  if (state.server_online) {
    persistSessionState('mobile_focus_switch');
  }
  // Keep Zone view static (never jump/scroll canvas when chatting or focusing in Zone)
  const activeView = state.activeView || state.view_mode || 'zone';
  const container = document.getElementById('web_canvas_container');
  if ((activeView === 'web' || activeView === 'split') && container && typeof container.scrollTo === 'function' && node && node.human_layer && node.human_layer.spatial_pos) {
    container.scrollTo({ left: Math.max(0, node.human_layer.spatial_pos.x - container.clientWidth / 2 + 110), top: Math.max(0, node.human_layer.spatial_pos.y - container.clientHeight / 2 + 80), behavior: 'smooth' });
  }
}

// Clicking a node syncs Layer 1 (Human Chat) + Layer 2 (AI Understanding) + Layer 3 (Project Map)
function selectFocus(id, opts = {}) {
  setActiveFocusNode(id, opts);
}

// Toggle for "Sync w/ Selection" - when disabled, zone_pinned_id stays unchanged
state.zone_topic_locked = false; // default: unlocked

function toggleLock(id, checked) {
  const node = state.nodes.find(n => n.id === id);
  if (node) {
    node.human_layer.manual_override_lock = checked;
    syncState();
    renderAll();
  }
}


// Modify status/urgency of nodes live from the web view
function updateNodeStatus(id, newStatus) {
  const node = state.nodes.find(n => n.id === id);
  if (node) {
    node.ai_layer.status = newStatus;
    stepWebAiLayout('urgency_updated', { skipRender: true });
    renderAll();
  }
}

function updateNodeUrgency(id, newUrgency) {
  const node = state.nodes.find(n => n.id === id);
  if (node) {
    node.ai_layer.foreground_urgency = parseInt(newUrgency, 10);
    stepWebAiLayout('urgency_updated', { skipRender: true });
    renderAll();
  }
}

function toggleWebScope() {
  if (typeof toggleWebFullSpace === 'function') {
    toggleWebFullSpace();
    return;
  }
  state.web_show_all = !state.web_show_all;
  const btn = document.getElementById('btn_web_scope');
  if (btn) {
    btn.textContent = state.web_show_all ? '🌌 Full Space (All Nodes)' : '🫧 Room Bubbles + Focus';
    btn.classList.toggle('active', !state.web_show_all);
  }
  renderWebView();
}

function getVisibleWebNodes(distances) {
  const projNodes = getProjectNodes();
  let pool = projNodes;
  if (state.what_if_bridge_active && state.what_if_target_project && state.what_if_target_project !== state.active_project_id) {
    pool = [...projNodes, ...getProjectNodes(state.what_if_target_project)];
    return pool;
  }
  if (state.web_show_all) return pool;

  const focusId = state.activeFocusNodeId || state.active_focus || state.zone_pinned_id || (pool[0] && pool[0].id);
  const anchor = pool.find(n => n.id === focusId) || pool[0];
  if (!anchor) return [];

  const neighborIds = new Set([anchor.id]);
  if (typeof getOneHopNeighbors === 'function') {
    getOneHopNeighbors(anchor).forEach(n => {
      if (n && n.id) neighborIds.add(n.id);
    });
  }
  (anchor.ai_layer?.edges || []).forEach(id => neighborIds.add(id));
  (anchor.topology?.inputs_from || []).forEach(id => neighborIds.add(id));
  (anchor.topology?.outputs_to || []).forEach(id => neighborIds.add(id));
  if (anchor.raw_parent_id) neighborIds.add(anchor.raw_parent_id);
  (state.directLogicalIds || []).forEach(id => neighborIds.add(id));
  if (distances && typeof distances === 'object') {
    Object.keys(distances).forEach(id => {
      if (distances[id] !== undefined && distances[id] <= 1) neighborIds.add(id);
    });
  }

  return pool.filter(n => neighborIds.has(n.id));
}

// Separated high-performance canvas edge + RAG ring drawer
function renderWebViewCanvasOnly() {
  if (!canvas || !ctx) return;
  resizeWebCanvasToFitNodes();
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const distances = computeDistances();
  const visibleNodes = getVisibleWebNodes(distances);
  const visibleIds = new Set(visibleNodes.map(n => n.id));

  const isEmotionView = (state.activeView === 'emotion' || state.view_mode === 'emotion');
  const flowLayout = isEmotionView ? computeEmotionFlowchartLayout(visibleNodes) : null;

  const getCenter = (node) => {
    const pos = (isEmotionView && node && node.emotionFlowPos)
      ? node.emotionFlowPos
      : ((node && node.human_layer && node.human_layer.spatial_pos) || { x: 100, y: 100 });
    const el = (typeof document !== 'undefined' && document.querySelector)
      ? document.querySelector(`.web-node[data-node-id="${node.id}"]`)
      : null;
    const w = el && el.offsetWidth ? el.offsetWidth : 220;
    const h = el && el.offsetHeight ? el.offsetHeight : 140;
    return {
      x: pos.x + w / 2,
      y: pos.y + h / 2,
      w,
      h
    };
  };

  if (isEmotionView && flowLayout) {
    // V3.6 Phase B: Emotion View ("The Story") operational flowchart edges + curved dashed return arcs underneath
    const returnPairSet = new Set(flowLayout.returnArcs.map(a => `${a.fromId}->${a.toId}`));
    visibleNodes.forEach(node => {
      const fromC = getCenter(node);
      (node.ai_layer?.edges || []).forEach(eid => {
        if (!visibleIds.has(eid) || returnPairSet.has(`${node.id}->${eid}`)) return;
        const target = visibleNodes.find(n => n.id === eid);
        if (!target) return;
        const toC = getCenter(target);
        ctx.save();
        ctx.beginPath();
        ctx.lineWidth = 2.2;
        ctx.strokeStyle = 'rgba(37, 99, 235, 0.55)';
        const midX = (fromC.x + toC.x) / 2;
        ctx.moveTo(fromC.x + fromC.w / 2, fromC.y);
        ctx.bezierCurveTo(midX, fromC.y, midX, toC.y, toC.x - toC.w / 2, toC.y);
        ctx.stroke();
        ctx.fillStyle = 'rgba(37, 99, 235, 0.75)';
        ctx.beginPath();
        ctx.arc(toC.x - toC.w / 2, toC.y, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      });
    });

    flowLayout.returnArcs.forEach(arc => {
      const fromNode = visibleNodes.find(n => n.id === arc.fromId);
      const toNode = visibleNodes.find(n => n.id === arc.toId);
      if (!fromNode || !toNode) return;
      const fromC = getCenter(fromNode);
      const toC = getCenter(toNode);
      const startY = fromC.y + fromC.h / 2;
      const endY = toC.y + toC.h / 2;
      ctx.save();
      ctx.beginPath();
      ctx.setLineDash([7, 5]);
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = '#DC2626';
      ctx.moveTo(fromC.x, startY);
      ctx.bezierCurveTo(fromC.x, arc.underY, toC.x, arc.underY, toC.x, endY);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#DC2626';
      ctx.font = 'bold 10px sans-serif';
      ctx.fillText('🔁 Cycle Return', (fromC.x + toC.x) / 2 - 36, arc.underY - 6);
      ctx.restore();
    });
    return;
  }

  const activeFocusId = state.activeFocusNodeId || state.active_focus || null;
  const anchor = visibleNodes.find(n => n.id === activeFocusId) || state.nodes.find(n => n.id === activeFocusId) || visibleNodes[0] || null;
  const anchorCenter = anchor ? getCenter(anchor) : { x: 980, y: 860 };

  // Draw subtle dashed Room Cluster outlines (only for visible multi-node rooms)
  const rooms = {};
  visibleNodes.forEach(n => {
    const room = n.ai_layer.room_cluster || 'Unclustered';
    if (!rooms[room]) {
      rooms[room] = { count: 0, minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    }
    const p = n.human_layer.spatial_pos;
    const c = getCenter(n);
    const r = rooms[room];
    r.count++;
    r.minX = Math.min(r.minX, p.x); r.maxX = Math.max(r.maxX, p.x + c.w);
    r.minY = Math.min(r.minY, p.y); r.maxY = Math.max(r.maxY, p.y + c.h);
  });

  Object.keys(rooms).forEach(room => {
    const r = rooms[room];
    if (r.count < 2) return;
    ctx.save();
    ctx.fillStyle = 'rgba(37,99,235,0.015)';
    ctx.fillRect(r.minX - 10, r.minY - 18, (r.maxX - r.minX) + 20, (r.maxY - r.minY) + 28);
    ctx.setLineDash([6, 6]);
    ctx.strokeStyle = 'rgba(37,99,235,0.18)';
    ctx.lineWidth = 1;
    ctx.strokeRect(r.minX - 10, r.minY - 18, (r.maxX - r.minX) + 20, (r.maxY - r.minY) + 28);
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(37,99,235,0.65)';
    ctx.font = 'bold 10px sans-serif';
    ctx.fillText(room, r.minX - 6, r.minY - 6);
    ctx.restore();
  });

  // Render V3.6 Goal Room intersection & V3.9 GOAL_FEEDS flow edges
  if (Array.isArray(state.web_room_edges) && state.web_room_edges.length) {
    state.web_room_edges.forEach(edge => {
      const rA = rooms[Object.keys(rooms).find(k => k.toLowerCase().includes(String(edge.from_room_id || '').replace(/^room-/, '').replace(/-/g, ' ')))];
      const rB = rooms[Object.keys(rooms).find(k => k.toLowerCase().includes(String(edge.to_room_id || '').replace(/^room-/, '').replace(/-/g, ' ')))];
      if (!rA || !rB) return;
      const ax = (rA.minX + rA.maxX) / 2, ay = (rA.minY + rA.maxY) / 2;
      const bx = (rB.minX + rB.maxX) / 2, by = (rB.minY + rB.maxY) / 2;
      const isGoalFeed = edge.flow_type === 'GOAL_FEEDS';
      ctx.save();
      ctx.beginPath();
      ctx.setLineDash(isGoalFeed ? [] : [6, 4]);
      ctx.strokeStyle = isGoalFeed ? 'rgba(13, 148, 136, 0.78)' : 'rgba(124, 58, 237, 0.55)';
      ctx.lineWidth = isGoalFeed ? 2.5 : Math.max(1.5, Math.min(4, (edge.relevance_weight || 0.5) * 4));
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
      ctx.setLineDash([]);
      if (isGoalFeed) {
        const ang = Math.atan2(by - ay, bx - ax);
        const tx = bx - Math.cos(ang) * 14, ty = by - Math.sin(ang) * 14;
        ctx.fillStyle = '#0D9488';
        ctx.beginPath();
        ctx.arc(tx, ty, 4, 0, Math.PI * 2);
        ctx.fill();
        if (edge.via_output) {
          ctx.font = 'bold 10px sans-serif';
          ctx.fillText(`→ ${String(edge.via_output).slice(0, 26)}`, (ax + bx) / 2 - 20, (ay + by) / 2 - 6);
        }
      }
      ctx.restore();
    });
  }

  // Render in-room logical-order links for sequential/dependent steps
  const activeProjRooms = (state.goal_rooms || []).filter(r => !r.project_id || r.project_id === state.active_project_id);
  activeProjRooms.forEach(rm => {
    (rm.in_room_logical_links || []).forEach(lnk => {
      const a = visibleNodes.find(n => n.id === lnk.from_id);
      const b = visibleNodes.find(n => n.id === lnk.to_id);
      if (!a || !b) return;
      const ca = getCenter(a), cb = getCenter(b);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(ca.x, ca.y);
      ctx.lineTo(cb.x, cb.y);
      ctx.strokeStyle = lnk.relation === 'FEEDS' ? 'rgba(13, 148, 136, 0.68)' : 'rgba(37, 99, 235, 0.45)';
      ctx.lineWidth = lnk.relation === 'FEEDS' ? 2.1 : 1.6;
      ctx.stroke();
      if (lnk.relation === 'FEEDS' && lnk.matched_token) {
        ctx.fillStyle = '#0F766E';
        ctx.font = 'bold 9px sans-serif';
        ctx.fillText(String(lnk.matched_token).slice(0, 22), (ca.x + cb.x) / 2 - 14, (ca.y + cb.y) / 2 - 4);
      }
      ctx.restore();
    });
  });
  const directLogicalSet = new Set(state.directLogicalIds || []);
  const drawnPairs = new Set();
  let drawnCount = 0;
  const maxEdges = 450;
  const orderedForEdges = visibleNodes.slice().sort((a, b) => {
    const aPri = (anchor && (a.id === anchor.id || distances[a.id] <= 1)) ? 0 : 1;
    const bPri = (anchor && (b.id === anchor.id || distances[b.id] <= 1)) ? 0 : 1;
    return aPri - bPri;
  });
  orderedForEdges.forEach(node => {
    if (drawnCount >= maxEdges) return;
    if (state.problem_filter_active && !node.ai_layer.connector_alert) return;
    if (!node.ai_layer.edges) return;
    const fromCenter = getCenter(node);
    node.ai_layer.edges.forEach(edgeId => {
      if (drawnCount >= maxEdges || !visibleIds.has(edgeId)) return;
      const pairKey = [node.id, edgeId].sort().join('--');
      if (drawnPairs.has(pairKey)) return;
      const target = state.nodes.find(n => n.id === edgeId);
      if (!target) return;
      if (state.problem_filter_active && !target.ai_layer.connector_alert) return;
      const touchesFocus = anchor && (node.id === anchor.id || target.id === anchor.id);
      if (touchesFocus) return; // Rendered below in high-contrast active highlight color
      drawnPairs.add(pairKey);
      drawnCount++;
      const toCenter = getCenter(target);
      const rel = (node.connectors?.closeness_scores && typeof node.connectors.closeness_scores[target.id] === 'number')
        ? node.connectors.closeness_scores[target.id]
        : ((node.topology?.connector_relatedness && typeof node.topology.connector_relatedness[target.id] === 'number')
          ? node.topology.connector_relatedness[target.id]
          : 0.35);
      ctx.save();
      ctx.beginPath();
      ctx.lineWidth = Number((1.4 + rel * 2.8).toFixed(2));
      const isMismatch = node.ai_layer.room_cluster !== target.ai_layer.room_cluster &&
                         !node.human_layer.human_verified_edges?.includes(target.id);
      ctx.strokeStyle = isMismatch ? 'rgba(217, 119, 6, 0.58)' : 'rgba(100, 116, 139, 0.52)';
      ctx.setLineDash(isMismatch ? [5, 5] : []);
      const sx = fromCenter.x + fromCenter.w / 2;
      const sy = fromCenter.y;
      const ex = toCenter.x - toCenter.w / 2;
      const ey = toCenter.y;
      const midX = (sx + ex) / 2;
      ctx.moveTo(sx, sy);
      ctx.bezierCurveTo(midX, sy, midX, ey, ex, ey);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = isMismatch ? 'rgba(217, 119, 6, 0.78)' : 'rgba(71, 85, 105, 0.75)';
      ctx.beginPath();
      ctx.arc(ex, ey, 3.5, 0, Math.PI * 2);
      ctx.fill();
      if (rel >= 0.4) {
        ctx.font = 'bold 9px sans-serif';
        ctx.fillText(rel.toFixed(2), midX - 10, (sy + ey) / 2 - 4);
      }
      ctx.restore();
    });
  });
  ctx.setLineDash([]);

  // Distinct active connector lines from focused node to direct logical nodes & document memory sections
  if (anchor) {
    const activeLinks = Array.isArray(anchor.logicalLinks) ? anchor.logicalLinks : [];
    const drawnActive = new Set();

    const drawFocusedConnector = (targetNode, kind) => {
      if (!targetNode || !visibleIds.has(targetNode.id) || targetNode.id === anchor.id) return;
      const key = `${targetNode.id}:${kind}`;
      if (drawnActive.has(key)) return;
      drawnActive.add(key);

      const tc = getCenter(targetNode);
      const isDocSection = kind === 'doc_section_up' || kind === 'doc_section_down';
      ctx.save();
      ctx.beginPath();
      ctx.lineWidth = isDocSection ? 2.5 : 3.0;
      ctx.strokeStyle = isDocSection ? '#7C3AED' : '#0284C7';
      ctx.setLineDash(isDocSection ? [6, 4] : []);
      ctx.moveTo(anchorCenter.x, anchorCenter.y);
      ctx.lineTo(tc.x, tc.y);
      ctx.stroke();

      // Endpoint dot for crisp directionality
      ctx.setLineDash([]);
      ctx.fillStyle = isDocSection ? '#7C3AED' : '#0284C7';
      ctx.beginPath();
      ctx.arc(tc.x, tc.y, 4.5, 0, Math.PI * 2);
      ctx.fill();

      // Section / logical pointer badge at midpoint
      const midX = (anchorCenter.x + tc.x) / 2;
      const midY = (anchorCenter.y + tc.y) / 2;
      const ptrLabel = isDocSection
        ? `${kind === 'doc_section_up' ? '⬆️' : '⬇️'} ${(targetNode.docMemoryRef && targetNode.docMemoryRef.pointerLabel) || 'Doc Section'}`
        : ((targetNode.docMemoryRef && targetNode.docMemoryRef.pointerLabel) || '🔗 Logical');
      ctx.font = 'bold 10px sans-serif';
      const w = ctx.measureText(ptrLabel).width + 10;
      ctx.fillStyle = isDocSection ? 'rgba(245, 243, 255, 0.94)' : 'rgba(240, 249, 255, 0.94)';
      ctx.fillRect(midX - w / 2, midY - 9, w, 16);
      ctx.strokeStyle = isDocSection ? '#A78BFA' : '#38BDF8';
      ctx.lineWidth = 1;
      ctx.strokeRect(midX - w / 2, midY - 9, w, 16);
      ctx.fillStyle = isDocSection ? '#5B21B6' : '#0369A1';
      ctx.fillText(ptrLabel, midX - w / 2 + 5, midY + 3);
      ctx.restore();
    };

    activeLinks.forEach(link => {
      const t = visibleNodes.find(n => n.id === link.targetId);
      if (t) drawFocusedConnector(t, link.kind);
    });

    visibleNodes.forEach(n => {
      if (n.id === anchor.id) return;
      if (distances[n.id] === 1 || directLogicalSet.has(n.id)) {
        drawFocusedConnector(n, 'direct_logical');
      }
    });
  }

  // Draw live cyan proximity tether line if dragging within 280px
  if (state.temp_proximity_tether) {
    const fromNode = state.nodes.find(n => n.id === state.temp_proximity_tether.from);
    const toNode = state.nodes.find(n => n.id === state.temp_proximity_tether.to);
    if (fromNode && toNode) {
      const fc = getCenter(fromNode);
      const tc = getCenter(toNode);
      ctx.beginPath();
      ctx.strokeStyle = '#06B6D4';
      ctx.lineWidth = 2;
      ctx.setLineDash([3, 3]);
      ctx.moveTo(fc.x, fc.y);
      ctx.lineTo(tc.x, tc.y);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  // WHAT_IF_BRIDGE_MODE: read-only dashed ghost_edges (opacity = 0.4) without mutating topology
  if (state.what_if_bridge_active && Array.isArray(state.ghost_edges) && state.ghost_edges.length) {
    ctx.save();
    ctx.globalAlpha = 0.4;
    ctx.strokeStyle = '#7C3AED';
    ctx.lineWidth = 2;
    ctx.setLineDash([7, 5]);
    state.ghost_edges.forEach(ge => {
      const fromNode = state.nodes.find(n => n.id === ge.from);
      const toNode = state.nodes.find(n => n.id === ge.to);
      if (!fromNode || !toNode) return;
      const fc = getCenter(fromNode);
      const tc = getCenter(toNode);
      ctx.beginPath();
      ctx.moveTo(fc.x, fc.y);
      ctx.lineTo(tc.x, tc.y);
      ctx.stroke();
      ctx.fillStyle = '#5B21B6';
      ctx.font = 'bold 10px sans-serif';
      ctx.fillText(`👻 ${ge.reason || 'Bridge'}`, (fc.x + tc.x) / 2, (fc.y + tc.y) / 2 - 4);
    });
    ctx.restore();
  }
}

function renderWebIdeaBubbleHtml(node, scopeRooms, pos, zVal, opacityClass, filterOpacityOverride) {
  const isActive = node.id === state.active_focus;
  const isRecentAiMove = state.last_ai_web_event && state.last_ai_web_event.nodeId === node.id;
  const isCoThoughtPaused = Boolean(node.lean_locked || node.sub_state === 'CO_THINKING_PAUSE' || node.stage_state === 'STAGED_CO_THOUGHT');
  const safeRoomAttr = String(node.ai_layer?.room_cluster || '').replace(/"/g, '&quot;');
  const pointerRooms = (node.room_memberships || []).map(m => scopeRooms.find(r => r.room_id === m.room_id)).filter(Boolean);
  const pointerHtml = pointerRooms.map(rm => `<span class="pointer-tree-badge" onclick="event.stopPropagation(); enterTempFocusRoom('${rm.room_id}'); switchExocortexView('rooms');">🗂️ z:${rm.layer_index ?? 0} ${escapeHtml(rm.goal_title)}</span>`).join('');
  const bubbleBorder = node.unaligned_ambiguous_flag ? '#F59E0B' : (isActive ? '#2563EB' : '#94A3B8');
  const plainSummary = sanitizeAiChatText(node.story_meaning?.plain_meaning || node.ai_explanation || node.raw_immutable?.text || '').slice(0, 96);
  const goalImpact = node.lean_check?.status === 'FAILED' ? '⚠️ Blocks goal (Lean check failed)' : (node.conflict_reason ? `⚠️ Conflict: ${node.conflict_reason.slice(0, 50)}` : `🟢 Supports ${escapeHtml(pointerRooms[0]?.goal_title || node.room_cluster || 'room')}`);
  return `<div class="web-node web-readonly web-idea-bubble ${opacityClass} ${isActive ? 'active-focus' : ''} ${isRecentAiMove ? 'ai-recent-move' : ''} ${isCoThoughtPaused ? 'co-thought-pause' : ''}" data-node-id="${node.id}" data-room="${safeRoomAttr}" style="left: ${pos.x}px; top: ${pos.y}px; border-color: ${bubbleBorder}; ${filterOpacityOverride}" onclick="selectNodeFromWeb('${node.id}')"><div style="display:flex;justify-content:space-between;align-items:center;gap:4px;margin-bottom:3px;"><span style="font-size:0.62rem;font-weight:800;color:#475569;">${escapeHtml(node.node_type || 'idea')} · z:${zVal}</span>${node.unaligned_ambiguous_flag ? `<span class="unaligned-ambiguous-chip">ambiguous</span>` : (node.collapsed_cluster_id && node.constituent_node_ids ? `<span style="font-size:0.58rem;background:#E0E7FF;color:#3730A3;padding:1px 5px;border-radius:999px;">×${node.constituent_node_ids.length}</span>` : '')}</div><div style="font-size:0.74rem;font-weight:700;color:#0F172A;line-height:1.25;">${escapeHtml(humanizeSymbolName(node.human_layer?.summary || node.id))}</div><div style="font-size:0.64rem;color:#334155;margin-top:3px;line-height:1.3;">${escapeHtml(plainSummary)}</div><div style="font-size:0.6rem;color:#1E40AF;margin-top:2px;font-weight:600;">${goalImpact}</div><details onclick="event.stopPropagation();" style="margin-top:3px;font-size:0.59rem;color:#64748B;"><summary style="cursor:pointer;">🔬 AI / Lean (${escapeHtml(node.lean_check?.status || 'UNCHECKED')})</summary><div style="margin-top:2px;white-space:pre-wrap;">${escapeHtml(node.ai_logic || '')}</div></details>${pointerHtml ? `<div style="display:flex;flex-wrap:wrap;gap:3px;margin-top:4px;">${pointerHtml}</div>` : ''}</div>`;
}

// Render Web View Canvas & Nodes
function renderWebView() {
  const layer = document.getElementById('web_nodes_layer');
  if (!canvas || !layer) return;

  // Dynamically expand canvas to fit all nodes & concentric rings
  resizeWebCanvasToFitNodes();

  // Compute hop distances & filter to focused Goal Room + shared intersection nodes (unless Full Space expanded)
  const distances = computeDistances();
  let visibleNodes = getVisibleWebNodes(distances);
  const isEmotionView = (state.activeView === 'emotion' || state.view_mode === 'emotion');
  if (isEmotionView) computeEmotionFlowchartLayout(visibleNodes);
  const activeFocusId = state.activeFocusNodeId || state.active_focus || null;
  const directLogicalSet = new Set(state.directLogicalIds || []);
  const directSectionSet = new Set(state.directLogicalSectionIds || []);

  const isZoomedOutBubbles = Boolean(state.web_nested_zoom_out || state.web_full_space_expanded);
  const goalRooms = !isEmotionView ? (state.goal_rooms || []).filter(r => !r.project_id || r.project_id === state.active_project_id) : [];
  const activeFocusRoom = !isEmotionView && typeof getActiveFocusRoom === 'function' ? getActiveFocusRoom() : null;
  if (!isEmotionView && !isZoomedOutBubbles && goalRooms.length > 0 && activeFocusRoom) {
    const expandedIds = new Set([...(activeFocusRoom.contained_node_ids || []), ...goalRooms.flatMap(r => r.shared_node_ids || [])]);
    const scoped = visibleNodes.filter(n => expandedIds.has(n.id));
    if (scoped.length > 0) visibleNodes = scoped;
  }

  const roomBubblesHtml = (!isEmotionView && goalRooms.length > 0) ? goalRooms.map((rm, idx) => {
    const rmNodes = getProjectNodes().filter(n => (rm.contained_node_ids || []).includes(n.id));
    const xs = rmNodes.map(n => (n.coords_2d?.x ?? n.human_layer?.spatial_pos?.x ?? (180 + idx * 320)));
    const ys = rmNodes.map(n => (n.coords_2d?.y ?? n.human_layer?.spatial_pos?.y ?? 140));
    const bx = xs.length ? Math.max(40, Math.min(...xs) - 16) : (120 + idx * 340);
    const by = ys.length ? Math.max(30, Math.min(...ys) - 48) : 80;
    const isFocusedRm = activeFocusRoom && activeFocusRoom.room_id === rm.room_id;
    const st = rm.room_urgency_stats || computeGoalRoomUrgencyStats(rm, rmNodes);
    const roomUrg = Number(st.urgency_score ?? st.max_urgency ?? 1);
    const statusColor = rm.status === 'APPROVED_COMMITTED' ? '#059669' : (rm.status === 'TEMP_FOCUS_ROOM' ? '#2563EB' : '#D97706');
    const sharedBadge = (rm.shared_node_ids || []).length ? ` · 🔗 ${rm.shared_node_ids.length} overlap` : '';
    return `<div onclick="enterTempFocusRoom('${rm.room_id}'); switchExocortexView('rooms');" style="position:absolute;left:${bx}px;top:${by}px;z-index:3;cursor:pointer;padding:4px 10px;border-radius:999px;background:${isFocusedRm ? '#1E40AF' : 'rgba(255,255,255,0.95)'};color:${isFocusedRm ? '#fff' : '#0F172A'};border:2px solid ${statusColor};font-size:0.68rem;font-weight:800;box-shadow:0 2px 6px rgba(15,23,42,0.1);white-space:nowrap;" title="Click to enter Goal Room (${escapeHtml(rm.status)})">🫧 z:${rm.layer_index ?? idx} ${escapeHtml(rm.goal_title)} · ${escapeHtml(rm.status)} (${rmNodes.length}${sharedBadge} · ⚡${roomUrg}/10)</div>`;
  }).join('') : '';

  // Render HTML overlay web-nodes
  layer.innerHTML = roomBubblesHtml + visibleNodes.map(node => {
    const pos = (isEmotionView && node.emotionFlowPos) ? node.emotionFlowPos : (node.coords_2d || node.human_layer.spatial_pos);
    const zVal = typeof pos.z === 'number' ? pos.z : (node.coords_3d?.z ?? 0);
    const dist = distances[node.id] !== undefined ? distances[node.id] : Infinity;

    // Filters: if problem connector filter is toggled, dim all non-problem nodes completely
    let filterOpacityOverride = '';
    if (state.problem_filter_active) {
      if (!node.ai_layer.connector_alert) {
        filterOpacityOverride = 'opacity: 0.1; pointer-events: none;';
      }
    }

    if (!isEmotionView && isZoomedOutBubbles) {
      return renderWebIdeaBubbleHtml(node, goalRooms, pos, zVal, 'fade-full', filterOpacityOverride);
    }

    const isActive = node.id === activeFocusId;
    const isDirectLogical = isActive || directLogicalSet.has(node.id) || (node.docMemoryRef && directSectionSet.has(node.docMemoryRef.sectionId));
    const isLocked = !!node.human_layer.manual_override_lock;
    const safeRoomAttr = String(node.ai_layer.room_cluster || '').replace(/"/g, '&quot;');

    let problemClass = '';
    let alertBadgeHtml = '';
    if (node.ai_layer.connector_alert) {
      problemClass = 'problem-connector-node';
      alertBadgeHtml = `<div class="connector-alert-badge" style="background-color: var(--danger); color: white; font-size: 0.6rem; padding: 2px 6px; border-radius: 4px; font-weight: bold; width: fit-content; margin-top: 4px;">⚠ ${node.ai_layer.connector_alert.split(' — ')[0]}</div>`;
    }

    let extraClass = '';
    if (isEmotionView) {
      if (isDirectLogical) {
        extraClass = `fade-full emotion-direct-logical ${isActive ? 'active-highlight focus-doc-node' : ''} ${problemClass}`;
      } else {
        // Non-direct nodes in Emotion View are colored strictly by deterministic urgency tier with no extra highlight glow
        extraClass = `${getUrgencyColorTierClass(node)}`;
      }
    } else {
      let opacityClass = (dist <= 1 || isDirectLogical) ? 'fade-full' : 'fade-dim';
      let isRedGlow = !node.skipped && (['broken', 'spec_conflict'].includes(node.ai_layer.status) || node.ai_layer.foreground_urgency === 3);
      const isBlindSpotPulse = !node.skipped && !isActive && (node.blind_spot_score || 0) >= 6.5;
      extraClass = `${opacityClass} ${isRedGlow ? 'red-glow-border' : ''} ${isBlindSpotPulse ? 'blind-spot-pulse' : ''} ${isActive ? 'active-highlight focus-doc-node' : (isDirectLogical ? 'direct-logical-neighbor' : '')} ${problemClass}`;
    }

    const docPointerHtml = (node.docMemoryRef && node.docMemoryRef.pointerLabel)
      ? `<div class="doc-pointer-chip" title="${escapeHtml(node.docMemoryRef.sectionTitle || node.docMemoryRef.docId)}">${escapeHtml(node.docMemoryRef.pointerLabel)}</div>`
      : '';
    const edgePillsHtml = (node.ai_layer.edges || []).map(edgeId => {
      const target = state.nodes.find(n => n.id === edgeId);
      const label = target ? target.human_layer.summary.slice(0, 14) : edgeId.slice(0, 8);
      return `<button class="node-icon-btn" title="Unlink from ${label}" onclick="event.stopPropagation(); unlinkNodes('${node.id}', '${edgeId}')">✂ ${label}</button>`;
    }).join('');

    const isPlainIdea = isPlainIdeaNode(node);
    const urg = computeLiveUrgency(node);
    const isCoThoughtPaused = Boolean(node.lean_locked || node.sub_state === 'CO_THINKING_PAUSE' || node.stage_state === 'STAGED_CO_THOUGHT');
    const isNestedChild = Boolean(state.web_nested_zoom_out && node.raw_parent_id);
    const urgReason = node.aiUrgency?.reason ? ` title="${escapeHtml(node.aiUrgency.reason)}"` : '';
    const urgBg = urg.skipped ? '#F1F5F9' : (isCoThoughtPaused ? '#FEF3C7' : (isPlainIdea ? '#EFF6FF' : (urg.score >= 7 ? '#FEE2E2' : (urg.score >= 4 ? '#FEF3C7' : '#ECFDF5'))));
    const urgFg = urg.skipped ? '#64748B' : (isCoThoughtPaused ? '#92400E' : (isPlainIdea ? '#1E40AF' : (urg.score >= 7 ? '#991B1B' : (urg.score >= 4 ? '#92400E' : '#065F46'))));
    const urgBorderLeft = urg.skipped ? '#94A3B8' : (isCoThoughtPaused ? '#D97706' : (isPlainIdea ? '#2563EB' : (urg.score >= 7 ? '#DC2626' : (urg.score >= 4 ? '#D97706' : '#10B981'))));
    const urgBadgeHtml = isPlainIdea
      ? `<span class="tag" style="font-size:0.62rem;font-weight:800;background:${urgBg};color:${urgFg};border:1px solid ${urgBorderLeft}44;"${urgReason}>🫧 z:${zVal} · ${escapeHtml(node.lean_check?.status || 'UNCHECKED')}</span>`
      : `<span class="tag" style="font-size:0.62rem;font-weight:800;background:${urgBg};color:${urgFg};border:1px solid ${urgBorderLeft}44;"${urgReason}>${isCoThoughtPaused ? '⏸️' : urg.icon} ${urg.score}/10${isCoThoughtPaused ? ' PAUSE' : (urg.kind === 'blocker' ? ' BLOCKER' : '')}</span>`;

    const couplingPct = Math.round(((node.webLayout && node.webLayout.focusEmotionCoupling) || 0) * 100);
    const connBadgeCount = (node.webLayout && typeof node.webLayout.connectionCount === 'number') ? node.webLayout.connectionCount : ((node.ai_layer && node.ai_layer.edges && node.ai_layer.edges.length) || 0);
    const isRecentAiMove = state.last_ai_web_event && state.last_ai_web_event.nodeId === node.id;

    return `
      <div class="web-node web-readonly ${extraClass}${isCoThoughtPaused ? ' co-thought-pause' : ''}${isNestedChild ? ' nested-zoom-child' : ''}${isRecentAiMove ? ' ai-recent-move' : ''}" onclick="setActiveFocusNode('${node.id}', { inspectOnly: true, source: 'web' })" style="left: ${pos.x}px; top: ${pos.y}px; border-left: 4px solid ${urgBorderLeft}; ${filterOpacityOverride}" data-node-id="${node.id}">
        <!-- AI-Only Spatial Layout Indicator Bar (Read-Only for Human) -->
        <div class="node-drag-handle" title="AI-managed position (${couplingPct}% closeness · ${connBadgeCount} link(s))"></div>

        <div class="node-card-header">
          <div style="display:flex;gap:4px;align-items:center;flex-wrap:wrap;">
            ${urgBadgeHtml}
            <span class="tag" style="font-size:0.58rem;background:#F1F5F9;color:#475569;" title="AI closeness coupling (${connBadgeCount} link(s))">🤖 ${couplingPct}% · ${connBadgeCount}🔗</span>
          </div>
          ${isRecentAiMove ? `<span class="tag" style="font-size:0.58rem;background:#DCFCE7;color:#166534;">⚡ ${escapeHtml(state.last_ai_web_event.action)}</span>` : ''}
        </div>

        ${dist !== Infinity ? `<div class="hop-badge">${dist} Hop${dist !== 1 ? 's' : ''}</div>` : ''}

        <h3 class="node-title-editable" style="cursor:pointer;">${escapeHtml(humanizeSymbolName(node.title || node.human_layer.summary))}</h3>
        <div class="node-notes-editable" style="cursor:pointer;">${escapeHtml(node.story_meaning?.plain_meaning || node.human_layer.raw_notes || '')}</div>

        <div style="display: flex; gap: 4px; align-items: center; flex-wrap: wrap;">
          <span class="tag">${escapeHtml(node.node_type || node.type || 'idea')}</span>
          <span class="tag" style="background-color: rgba(37,99,235,0.08); color: var(--accent-color); font-size: 0.6rem;">${escapeHtml(node.room || node.ai_layer.room_cluster)}</span>
          ${(node.room_memberships && node.room_memberships.length > 1) ? `<span class="tag" style="background:#EDE9FE;color:#5B21B6;font-size:0.58rem;">🔗 ${node.room_memberships.length} rooms</span>` : ''}
          ${node.lean_check ? `<span class="tag" style="font-size:0.58rem;background:${node.lean_check.status === 'VERIFIED' ? '#DCFCE7' : (node.lean_check.status === 'FAILED' ? '#FEE2E2' : '#F1F5F9')};color:${node.lean_check.status === 'VERIFIED' ? '#166534' : (node.lean_check.status === 'FAILED' ? '#991B1B' : '#475569')};">${escapeHtml(node.lean_check.status)}</span>` : ''}
        </div>
        ${docPointerHtml}
        ${alertBadgeHtml}
      </div>
    `;
  }).join('');

  if (typeof renderWebAiLiveHud === 'function') renderWebAiLiveHud();
  if (typeof renderWebMermaidBlueprint === 'function') renderWebMermaidBlueprint();
  // Re-draw canvas edges & room outlines after DOM heights settle
  renderWebViewCanvasOnly();
}

// Blur persistence callbacks for Canvas Editable Cards (touches sync_meta for LWW)
function onCanvasCardTitleBlur(nodeId, newText) {
  const node = state.nodes.find(n => n.id === nodeId);
  if (node) {
    const trimmed = newText.trim();
    if (trimmed && node.human_layer.summary !== trimmed) {
      ensureV32NodeFields(node);
      const prevSnapshot = JSON.parse(JSON.stringify(node));
      const oldTitle = node.human_layer.summary;
      node.human_layer.summary = trimmed;
      node.cognitive.title = trimmed;
      touchNodeSyncMeta(node, 'human_node_inspector', {
        action: 'update',
        summary: `Renamed "${oldTitle}" -> "${trimmed}"`,
        prevSnapshot
      });
      syncState();
      renderAll();
    }
  }
}

function onCanvasCardNotesBlur(nodeId, newText) {
  const node = state.nodes.find(n => n.id === nodeId);
  if (node) {
    const trimmed = newText.trim();
    if (node.human_layer.raw_notes !== trimmed) {
      ensureV32NodeFields(node);
      const prevSnapshot = JSON.parse(JSON.stringify(node));
      node.human_layer.raw_notes = trimmed;
      touchNodeSyncMeta(node, 'human_node_inspector', {
        action: 'update',
        summary: `Edited notes on "${node.human_layer.summary || node.id}"`,
        prevSnapshot
      });
      syncState();
      renderAll();
    }
  }
}

// Direct Canvas Card Spawner (project-scoped & V3.2 initialized)
function createNewCanvasNode() {
  const id = 'custom-' + Math.random().toString(36).substring(2, 9);
  const projNodes = getProjectNodes();
  const anchor = projNodes.find(n => n.id === state.active_focus);
  const canLink = anchor && !isDisjointLocked(id, anchor.id);

  const newNode = {
    id,
    node_id: id,
    project_id: state.active_project_id,
    node_type: 'task',
    raw_parent_id: canLink ? anchor.id : null,
    type: "task",
    human_layer: {
      summary: "Double-Click to Edit Title",
      raw_notes: "Add some conceptual notes here...",
      spatial_pos: { x: 300, y: 300, z: 0 },
      manual_override_lock: false
    },
    ai_layer: {
      room_cluster: anchor ? anchor.ai_layer.room_cluster : "Unclustered Thoughts",
      source_pointer: "Custom Canvas Spawner",
      status: "healthy",
      foreground_urgency: 1,
      helper_notes: "Manually spawned canvas node.",
      edges: canLink ? [anchor.id] : []
    }
  };
  ensureV32NodeFields(newNode);
  touchNodeSyncMeta(newNode, 'human_node_inspector');

  const finalPos = computeNonOverlappingPos(canLink ? [anchor.id] : [], newNode.ai_layer.room_cluster);
  newNode.human_layer.spatial_pos = finalPos;

  if (canLink) {
    ensureV32NodeFields(anchor);
    if (!anchor.ai_layer.edges.includes(newNode.id)) anchor.ai_layer.edges.push(newNode.id);
    if (!newNode.ai_layer.edges.includes(anchor.id)) newNode.ai_layer.edges.push(anchor.id);
    if (!anchor.topology.outputs_to.includes(newNode.id)) anchor.topology.outputs_to.push(newNode.id);
    if (!newNode.topology.inputs_from.includes(anchor.id)) newNode.topology.inputs_from.push(anchor.id);
    touchNodeSyncMeta(anchor, 'human_node_inspector');
  }

  state.nodes.push(newNode);
  state.active_focus = newNode.id;

  evaluateProblemConnectors();
  syncState();
  renderAll();
}

// Floating Smart Quick Ingest handler (respects Explain Mode, Dedup, Disjoint Locks & Active Project)
async function triggerQuickCanvasIngest() {
  const inputEl = document.getElementById('canvas_quick_input');
  if (!inputEl) return;
  const rawText = inputEl.value.trim();
  if (!rawText) return;
  if (state.explain_mode) {
    inputEl.value = '';
    await runGraphExplainer(rawText);
    return;
  }

  if (state.is_splitting) return;
  state.is_splitting = true;

  const buttonEl = document.querySelector('#canvas_quick_ingest button');
  const originalText = buttonEl ? buttonEl.textContent : '';
  if (buttonEl) buttonEl.textContent = '⏳ Organizing...';

  const codeSplit = detectAndSplitPastedCode(rawText);
  if (codeSplit.handled) {
    inputEl.value = '';
    const pinned = getProjectNodes().find(n => n.id === state.zone_pinned_id) || getProjectNodes()[0];
    if (pinned) {
      if (!Array.isArray(pinned.chat_history)) pinned.chat_history = [];
      pinned.chat_history.push({ role: 'ai', text: codeSplit.message, pseudocode: '', staged_fix: '' });
    }
    state.is_splitting = false;
    if (buttonEl) buttonEl.textContent = originalText || 'Organize';
    syncState();
    renderAll();
    return;
  }

  const projectNodes = getProjectNodes();
  const anchorNode = rawText.length > 60 ? persistRawAnchor(rawText, 'human_zone_input') : null;
  // Rule 2: Deterministic structural split only (never call LLM on split; stage for binary Approve/Decline)
  const splitItems = heuristicGnosisSplit(rawText, projectNodes) || [];

  splitItems.forEach(item => {
    const id = 'quick-' + Math.random().toString(36).substring(2, 9);
    const validRelatedIds = (item.related_node_ids || [])
      .map(rid => String(rid).trim())
      .filter(rid => projectNodes.some(n => n.id === rid) && !isDisjointLocked(id, rid));

    const parentId = (state.active_focus && projectNodes.some(n => n.id === state.active_focus) ? state.active_focus : null) || validRelatedIds[0] || (anchorNode ? anchorNode.id : null);

    const newNode = {
      id,
      node_id: id,
      project_id: state.active_project_id,
      node_type: item.type === 'function' ? 'code_unit' : 'task',
      raw_parent_id: parentId,
      type: item.type || "task",
      human_layer: {
        summary: item.summary,
        raw_notes: item.raw_notes,
        spatial_pos: { x: 300, y: 300, z: 0 },
        manual_override_lock: false
      },
      ai_layer: {
        room_cluster: item.room_cluster || "Autonomous Thoughts",
        source_pointer: "Quick Canvas Ingest",
        status: "healthy",
        foreground_urgency: item.foreground_urgency || 1,
        helper_notes: item.helper_notes || '',
        edges: validRelatedIds
      }
    };
    ensureV32NodeFields(newNode);
    touchNodeSyncMeta(newNode, 'ai_gnosis_split');
    state.staging_nodes.push(newNode);
  });

  detectConflictClusters();
  inputEl.value = '';
  state.is_splitting = false;
  if (buttonEl) buttonEl.textContent = originalText;
  evaluateProblemConnectors();
  syncState();
  renderAll();
}

// Rescue any nodes trapped in negative, exploded, or off-edge coordinates
function normalizeCanvasCoordinates() {
  (state.nodes || []).forEach((n, idx) => {
    if (!n.human_layer) n.human_layer = {};
    if (!n.human_layer.spatial_pos) n.human_layer.spatial_pos = { x: 120, y: 120, z: 0 };
    const rawX = Number(n.human_layer.spatial_pos.x);
    const rawY = Number(n.human_layer.spatial_pos.y);
    const col = idx % 8;
    const row = Math.floor(idx / 8);
    n.human_layer.spatial_pos.x = (Number.isFinite(rawX) && rawX >= 60 && rawX <= 6000) ? Math.round(rawX) : (120 + col * 280);
    n.human_layer.spatial_pos.y = (Number.isFinite(rawY) && rawY >= 60 && rawY <= 6000) ? Math.round(rawY) : (120 + row * 220);
    if (n.webLayout && typeof n.webLayout === 'object') {
      if (!Number.isFinite(n.webLayout.x) || n.webLayout.x < 60 || n.webLayout.x > 6000) n.webLayout.x = n.human_layer.spatial_pos.x;
      if (!Number.isFinite(n.webLayout.y) || n.webLayout.y < 60 || n.webLayout.y > 6000) n.webLayout.y = n.human_layer.spatial_pos.y;
      n.webLayout.vx = 0;
      n.webLayout.vy = 0;
    }
  });
}

function unlockAndOrganizeAll() {
  getProjectNodes().forEach(n => {
    if (n.human_layer) n.human_layer.manual_override_lock = false;
  });
  normalizeCanvasCoordinates();
  stepWebAiLayout('graph_mutated');
}

function computeWebSpatialWeights(nodes = getProjectNodes(), edges = null, focusNodeId = null) {
  const list = Array.isArray(nodes) ? nodes : [];
  if (!list.length) return new Map();

  const byId = new Map(list.map(n => [n.id, n]));
  const focusId = (focusNodeId && byId.has(focusNodeId))
    ? focusNodeId
    : ((state.focusNodeId && byId.has(state.focusNodeId)) ? state.focusNodeId : list[0].id);

  const adj = new Map();
  list.forEach(n => adj.set(n.id, new Set()));

  const linkEdge = (aId, bId) => {
    if (!aId || !bId || aId === bId || !byId.has(aId) || !byId.has(bId)) return;
    if (isDisjointLocked(aId, bId)) return;
    adj.get(aId).add(bId);
    adj.get(bId).add(aId);
  };

  if (Array.isArray(edges)) {
    edges.forEach(e => {
      if (e && e.from && e.to) linkEdge(e.from, e.to);
    });
  } else {
    list.forEach(n => {
      (Array.isArray(n.ai_layer && n.ai_layer.edges) ? n.ai_layer.edges : []).forEach(tid => linkEdge(n.id, tid));
      (Array.isArray(n.logicalLinks) ? n.logicalLinks : []).forEach(l => {
        if (l && l.targetId) linkEdge(n.id, l.targetId);
      });
    });
  }

  const hopMap = new Map();
  list.forEach(n => hopMap.set(n.id, Infinity));
  if (focusId && byId.has(focusId)) {
    hopMap.set(focusId, 0);
    const queue = [focusId];
    while (queue.length) {
      const curr = queue.shift();
      const d = hopMap.get(curr);
      adj.get(curr).forEach(nb => {
        if (hopMap.get(nb) === Infinity) {
          hopMap.set(nb, d + 1);
          queue.push(nb);
        }
      });
    }
  }

  const weights = new Map();
  list.forEach(n => {
    ensureV32NodeFields(n);
    const hopDistance = hopMap.get(n.id);
    const connectionCount = adj.get(n.id).size;
    const urg = computeLiveUrgency(n);
    const isBlocker = urg.kind === 'blocker' || ['broken', 'spec_conflict'].includes(n.ai_layer?.status);
    const emotionBase = urg.skipped ? 0 : Math.min(1, (urg.score / 10) + (isBlocker ? 0.15 : 0));

    let hopFactor = 0.06;
    if (hopDistance === 0) hopFactor = 1.0;
    else if (hopDistance === 1) hopFactor = 0.82;
    else if (hopDistance === 2) hopFactor = 0.48;
    else if (Number.isFinite(hopDistance)) hopFactor = 0.22;

    const degreeFactor = Math.min(1, connectionCount / 6);
    const relMap = n.topology?.connector_relatedness || {};
    const focusRel = n.id === focusId ? 1 : (typeof relMap[focusId] === 'number' ? relMap[focusId] : 0);
    const focusEmotionCoupling = (connectionCount === 0 || hopDistance === Infinity)
      ? Number(Math.min(0.24, emotionBase * 0.22 + focusRel * 0.15).toFixed(3))
      : Number(Math.min(1, hopFactor * 0.44 + focusRel * 0.26 + emotionBase * 0.20 + degreeFactor * 0.10).toFixed(3));

    n.webLayout.hopDistance = hopDistance;
    n.webLayout.connectionCount = connectionCount;
    n.webLayout.focusEmotionCoupling = focusEmotionCoupling;
    n.webLayout.pinnedByAi = (n.id === focusId);
    weights.set(n.id, { hopDistance, connectionCount, focusEmotionCoupling, focusRel, adj: Array.from(adj.get(n.id)) });
  });

  return weights;
}

// V3.6 Phase B: Emotion View ("The Story") Top-Left Operational Flowchart Layout
// Progression left -> right; parallel branches stacked top -> bottom; cycles tracked as return arcs underneath.
function computeEmotionFlowchartLayout(projNodes = getProjectNodes()) {
  const list = Array.isArray(projNodes) ? projNodes : [];
  const posMap = new Map();
  if (!list.length) return { posMap, returnArcs: [] };

  const nodeMap = new Map(list.map(n => [n.id, n]));
  const inDeg = new Map();
  const outEdges = new Map();
  list.forEach(n => { inDeg.set(n.id, 0); outEdges.set(n.id, []); });

  list.forEach(n => {
    const outs = ((n.ai_layer && n.ai_layer.edges) || []).filter(eid => eid && eid !== n.id && nodeMap.has(eid) && !isDisjointLocked(n.id, eid));
    outs.forEach(eid => {
      outEdges.get(n.id).push(eid);
      inDeg.set(eid, (inDeg.get(eid) || 0) + 1);
    });
  });

  // Kahn-inspired rank assignment (handles cycles cleanly by breaking back-edges)
  const rankMap = new Map();
  const queue = list.filter(n => (inDeg.get(n.id) || 0) === 0).map(n => n.id);
  if (!queue.length && list[0]) queue.push(list[0].id);
  queue.forEach(id => rankMap.set(id, 0));

  const visited = new Set();
  while (queue.length) {
    const u = queue.shift();
    if (visited.has(u)) continue;
    visited.add(u);
    const uRank = rankMap.get(u) || 0;
    (outEdges.get(u) || []).forEach(v => {
      if (!visited.has(v)) {
        rankMap.set(v, Math.max(rankMap.get(v) || 0, uRank + 1));
        queue.push(v);
      }
    });
  }
  list.forEach(n => {
    if (!rankMap.has(n.id)) rankMap.set(n.id, 0);
  });

  const cols = new Map();
  list.forEach(n => {
    const r = rankMap.get(n.id) || 0;
    if (!cols.has(r)) cols.set(r, []);
    cols.get(r).push(n);
  });

  const ORIGIN_X = 90, ORIGIN_Y = 110, COL_STEP = 310, ROW_STEP = 215;
  let maxY = ORIGIN_Y;
  Array.from(cols.keys()).sort((a, b) => a - b).forEach(r => {
    const colNodes = cols.get(r).sort((a, b) => computeLiveUrgency(b).score - computeLiveUrgency(a).score);
    colNodes.forEach((n, rowIdx) => {
      const x = ORIGIN_X + r * COL_STEP;
      const y = ORIGIN_Y + rowIdx * ROW_STEP;
      maxY = Math.max(maxY, y + 170);
      n.emotionFlowPos = { x, y, rank: r, row: rowIdx };
      posMap.set(n.id, n.emotionFlowPos);
    });
  });

  const returnArcs = [];
  list.forEach(n => {
    const fromRank = rankMap.get(n.id) || 0;
    (outEdges.get(n.id) || []).forEach(eid => {
      const toRank = rankMap.get(eid) || 0;
      if (toRank <= fromRank) {
        returnArcs.push({ fromId: n.id, toId: eid, underY: maxY + 48 + returnArcs.length * 18 });
      }
    });
  });
  return { posMap, returnArcs };
}

function stepWebAiLayout(trigger = 'graph_mutated', opts = {}) {
  const nodes = getProjectNodes();
  if (!nodes.length) return;
  state.lastLayoutTrigger = trigger;
  const focusId = state.activeFocusNodeId || state.active_focus || state.focusNodeId || nodes[0].id;
  state.focusNodeId = focusId;
  normalizeCanvasCoordinates();
  computeWebSpatialWeights(nodes, null, focusId);
  if (typeof syncProjectSpaceChartAndGoalRooms === 'function') {
    syncProjectSpaceChartAndGoalRooms(state.active_project_id);
  }
  nodes.forEach(n => {
    const nx = Math.max(60, Math.round(n.coords_2d?.x ?? n.human_layer?.spatial_pos?.x ?? 200));
    const ny = Math.max(60, Math.round(n.coords_2d?.y ?? n.human_layer?.spatial_pos?.y ?? 200));
    if (n.webLayout) { n.webLayout.x = nx; n.webLayout.y = ny; n.webLayout.vx = 0; n.webLayout.vy = 0; }
    if (n.human_layer) { n.human_layer.manual_override_lock = false; n.human_layer.spatial_pos = { x: nx, y: ny, z: 0 }; }
    if (typeof document !== 'undefined' && document.querySelector) {
      const cardEl = document.querySelector(`.web-node[data-node-id="${n.id}"]`);
      if (cardEl) { cardEl.style.left = `${nx}px`; cardEl.style.top = `${ny}px`; }
    }
  });
  if (!opts.skipSync) { evaluateProblemConnectors(); syncState(); }
  if (!opts.skipRender) {
    renderWebView();
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => renderWebViewCanvasOnly());
  }
  return;
}

function _legacyColumnStepWebAiLayoutUnused(trigger = 'graph_mutated', opts = {}) {
  const nodes = getProjectNodes();
  if (!nodes.length) return;
  state.lastLayoutTrigger = trigger;
  const focusId = state.activeFocusNodeId || state.active_focus || state.focusNodeId || nodes[0].id;
  state.focusNodeId = focusId;
  normalizeCanvasCoordinates();
  const weights = computeWebSpatialWeights(nodes, null, focusId);
  const nodeMap = new Map(nodes.map(n => [n.id, n]));

  // Deterministic Left-to-Right topological rank + Top-to-Bottom branches
  const inDeg = new Map();
  const outEdges = new Map();
  nodes.forEach(n => { inDeg.set(n.id, 0); outEdges.set(n.id, []); });
  nodes.forEach(n => {
    const outs = ((n.connectors && n.connectors.uses) || (n.ai_layer && n.ai_layer.edges) || [])
      .filter(eid => eid && eid !== n.id && nodeMap.has(eid) && !isDisjointLocked(n.id, eid));
    outs.forEach(eid => {
      outEdges.get(n.id).push(eid);
      inDeg.set(eid, (inDeg.get(eid) || 0) + 1);
    });
  });

  const rankMap = new Map();
  const q = nodes.filter(n => (inDeg.get(n.id) || 0) === 0).map(n => n.id);
  if (!q.length && nodes[0]) q.push(nodes[0].id);
  q.forEach(id => rankMap.set(id, 0));
  const seen = new Set();
  while (q.length) {
    const u = q.shift();
    if (seen.has(u)) continue;
    seen.add(u);
    const ur = rankMap.get(u) || 0;
    (outEdges.get(u) || []).forEach(v => {
      if (!seen.has(v)) {
        rankMap.set(v, Math.max(rankMap.get(v) || 0, ur + 1));
        q.push(v);
      }
    });
  }
  nodes.forEach(n => { if (!rankMap.has(n.id)) rankMap.set(n.id, 0); });

  const cols = new Map();
  nodes.forEach(n => {
    const r = rankMap.get(n.id) || 0;
    if (!cols.has(r)) cols.set(r, []);
    cols.get(r).push(n);
  });

  const getSize = (n) => {
    const el = (typeof document !== 'undefined' && document.querySelector) ? document.querySelector(`.web-node[data-node-id="${n.id}"]`) : null;
    return { w: el ? Math.max(220, el.offsetWidth) : 220, h: el ? Math.max(150, el.offsetHeight) : 170 };
  };

  const ORIGIN_X = 90, ORIGIN_Y = 90, COL_STEP = 310, ROW_STEP = 215;
  const slotMap = new Map();
  Array.from(cols.keys()).sort((a, b) => a - b).forEach(r => {
    const colNodes = cols.get(r).sort((a, b) => {
      const ra = String(a.room || a.ai_layer?.room_cluster || '');
      const rb = String(b.room || b.ai_layer?.room_cluster || '');
      if (ra !== rb) return ra.localeCompare(rb);
      const wa = (weights.get(a.id)?.focusEmotionCoupling || 0);
      const wb = (weights.get(b.id)?.focusEmotionCoupling || 0);
      return wb - wa || String(a.id).localeCompare(String(b.id));
    });
    colNodes.forEach((n, rowIdx) => {
      const sz = getSize(n);
      const wInfo = weights.get(n.id) || { focusEmotionCoupling: 0.1, adj: [] };
      const tx = ORIGIN_X + r * COL_STEP;
      const ty = ORIGIN_Y + rowIdx * ROW_STEP;
      slotMap.set(n.id, {
        node: n, x: tx, y: ty, targetX: tx, targetY: ty,
        vx: 0, vy: 0, w: sz.w, h: sz.h,
        lock: n.id === focusId, adj: wInfo.adj || [], coupling: wInfo.focusEmotionCoupling
      });
    });
  });

  const slots = Array.from(slotMap.values());
  const MIN_AABB_PAD_X = 36;
  const MIN_AABB_PAD_Y = 32;
  for (let pass = 0; pass < 140; pass++) {
    slots.forEach(s => {
      if (s.lock) return;
      let fx = (s.targetX - s.x) * 0.22, fy = (s.targetY - s.y) * 0.22;
      s.adj.forEach(nbId => {
        const nb = slotMap.get(nbId);
        if (!nb) return;
        const rel = (s.node.topology?.connector_relatedness && typeof s.node.topology.connector_relatedness[nbId] === 'number')
          ? s.node.topology.connector_relatedness[nbId]
          : 0.25;
        const degScale = Math.max(1, s.adj.length * 0.35);
        const pull = (0.03 + s.coupling * 0.04 + rel * 0.07) / degScale;
        fx += (nb.x - s.x) * pull; fy += (nb.y - s.y) * pull;
      });
      s.vx = Math.max(-180, Math.min(180, (s.vx + fx) * 0.55));
      s.vy = Math.max(-180, Math.min(180, (s.vy + fy) * 0.55));
      s.x = Math.max(60, Math.min(4800, s.x + s.vx));
      s.y = Math.max(60, Math.min(4800, s.y + s.vy));
    });
    let overlapped = false;
    for (let i = 0; i < slots.length; i++) {
      for (let j = i + 1; j < slots.length; j++) {
        const a = slots[i], b = slots[j];
        const minW = Math.max(256, Math.max(a.w, b.w) + MIN_AABB_PAD_X);
        const minH = Math.max(188, Math.max(a.h, b.h) + MIN_AABB_PAD_Y);
        const dx = b.x - a.x, dy = b.y - a.y, ox = minW - Math.abs(dx), oy = minH - Math.abs(dy);
        if (ox > 0 && oy > 0) {
          overlapped = true;
          const pushX = ox < oy ? (dx >= 0 ? 1 : -1) * (ox + 10) : 0;
          const pushY = ox < oy ? 0 : (dy >= 0 ? 1 : -1) * (oy + 10);
          if (a.lock) { b.x += pushX; b.y += pushY; }
          else if (b.lock) { a.x -= pushX; a.y -= pushY; }
          else { a.x -= pushX * 0.5; a.y -= pushY * 0.5; b.x += pushX * 0.5; b.y += pushY * 0.5; }
        }
      }
    }
    if (!overlapped && pass > 12) break;
  }

  slots.forEach(s => {
    const nx = Math.max(60, Math.round(s.x)), ny = Math.max(60, Math.round(s.y));
    s.node.webLayout.x = nx; s.node.webLayout.y = ny;
    s.node.webLayout.vx = Number(s.vx.toFixed(2)); s.node.webLayout.vy = Number(s.vy.toFixed(2));
    s.node.human_layer.manual_override_lock = false;
    s.node.human_layer.spatial_pos.x = nx; s.node.human_layer.spatial_pos.y = ny;
    if (typeof document !== 'undefined' && document.querySelector) {
      const cardEl = document.querySelector(`.web-node[data-node-id="${s.node.id}"]`);
      if (cardEl) { cardEl.style.left = `${nx}px`; cardEl.style.top = `${ny}px`; }
    }
  });

  if (!opts.skipSync) { evaluateProblemConnectors(); syncState(); }
  if (!opts.skipRender) {
    renderWebView();
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => renderWebViewCanvasOnly());
  }
}

function autoOrganizeCanvasLayout() {
  stepWebAiLayout('graph_mutated');
  const container = (typeof document !== 'undefined' && document.getElementById) ? document.getElementById('web_canvas_container') : null;
  const anchor = getProjectNodes().find(n => n.id === state.focusNodeId) || getProjectNodes()[0];
  if (container && anchor && anchor.human_layer && anchor.human_layer.spatial_pos && typeof container.scrollTo === 'function') {
    container.scrollTo({ left: Math.max(0, anchor.human_layer.spatial_pos.x - container.clientWidth / 2 + 110), top: Math.max(0, anchor.human_layer.spatial_pos.y - container.clientHeight / 2 + 80), behavior: 'smooth' });
  }
}
// Shared deep read-only parser for Auto Pitcher Code.gs (extracts code bodies, human definitions & call graph)
function parseAutoPitcherText(codeText) {
  const lines = String(codeText || '').split(/\r?\n/);
  const items = [];
  const fnBodies = [];

  const classifyRoom = (name, body) => {
    const s = `${name} ${body}`;
    if (/sendZone|Gnosis|Scratchpad|ExplainMode|GraphExplainer|RawAnchor|dedupLookup|MergedSpec/i.test(name)) return 'Layer 1 · Human Chat';
    if (/RoomsWiki|V32Node|V29Node|mergeNodesLWW|DeviceConflict|syncState|loadNodes|EmotionState|BlindSpot/i.test(name)) return 'Layer 2 · AI Spec & Sync';
    if (/WebView|Canvas|WhatIfBridge|HARD_SEVER|scanActiveProject|parseAutoPitcher|retitle|Organize/i.test(name)) return 'Layer 3 · Project Map';
    if (/ZeroEgress|Sandbox|dagSort|validateLocalTarget|stage_patch|commitStagedPatch|LockedAssertions/i.test(name)) return 'Sandbox & Security';
    if (/Gemini|ModelSelector|ApiKey/i.test(name)) return 'Gemini Models';
    if (/Discord|Guild|Channel|Thread|Webhook|CH_|DM_/i.test(s)) return 'Discord Core';
    if (/Onboard|OwnerOperator|ConfirmDriver|Promote/i.test(s)) return 'Driver Onboarding';
    if (/FormatAsCleanTables|setupAndStyleSheet|Active_Drivers|Staging_Negotiations|Carriers|Sheet|Range|SH_|TAB_/i.test(s)) return 'Sheet Persistence';
    if (/Broker|Offer|Pitch|Negotiation|Email|Counter/i.test(s)) return 'Broker & AI Pitch';
    return 'System & Tests';
  };

  const describeFunctionPlainEnglish = (name, args, body) => {
    if (name === 'formatAsCleanTables') {
      return 'Creates and styles the 6 core Google Sheets tabs (Staging_Negotiations, Active_Drivers, Carriers, Ratings, Rulebook) and automatically upgrades legacy 13-column driver rows into the new 15-column Active_Drivers layout.';
    }
    const sheets = Array.from(new Set((body.match(/\b(?:Staging_Negotiations|Active_Drivers|Carriers|Ratings|Rulebook)\b/g) || []))).slice(0, 4);
    const channels = Array.from(new Set((body.match(/\b(?:CH|SH|TAB)_[A-Z0-9_]+\b/g) || []))).slice(0, 4);
    const actions = [];
    if (/UrlFetchApp|Webhook|discord\.com/i.test(body)) actions.push('calls external Discord/HTTP webhooks');
    if (/getSheetByName|insertSheet|getRange|setValues/i.test(body)) actions.push('reads or updates Google Sheet records');
    if (/GmailApp|MailApp|sendEmail|createDraft/i.test(body)) actions.push('processes or sends broker emails');
    if (/Guild|Thread|Channel/i.test(body)) actions.push('manages private driver Discord channels');
    if (/test|assert|check/i.test(name)) actions.push('runs verification or compliance checks');
    const summaryAct = actions.length ? actions.join(', ') : 'executes internal Auto Pitcher logic';
    const inputs = args.trim() ? `Takes (${args.trim()}) and ` : '';
    const refs = [...sheets, ...channels];
    const refText = refs.length ? ` Works with: ${refs.join(', ')}.` : '';
    return `${inputs}${summaryAct}.${refText}`;
  };

  for (let i = 0; i < lines.length; i++) {
    const fnm = lines[i].match(/^function\s+([A-Za-z0-9_$]+)\s*\(([^)]*)\)/);
    if (fnm) {
      const name = fnm[1], args = fnm[2] || '';
      let depth = 0, started = false, endIdx = i;
      for (let j = i; j < Math.min(lines.length, i + 500); j++) {
        for (let k = 0; k < lines[j].length; k++) {
          if (lines[j][k] === '{') { depth++; started = true; }
          else if (lines[j][k] === '}') { depth--; }
        }
        endIdx = j;
        if (started && depth <= 0) break;
      }
      const fullBody = lines.slice(i, endIdx + 1).join('\n');
      const locCount = endIdx - i + 1;
      const item = {
        id: 'fn-' + name,
        name,
        kind: 'function',
        loc_count: locCount,
        source_pointer: `Auto Pitcher/Code.gs:${i + 1}-${endIdx + 1}`,
        raw_notes: describeFunctionPlainEnglish(name, args, fullBody),
        code_snippet: fullBody,
        helper_notes: `<strong>λ Inputs:</strong> <code>(${args.trim() || 'none'})</code> | <strong>Lines:</strong> ${i + 1}–${endIdx + 1} (${locCount} LOC)`,
        room_cluster: classifyRoom(name, fullBody),
        foreground_urgency: /onOpen|formatAsCleanTables|processOwnerOperator|checkBroker/i.test(name) ? 2 : 1,
        edges: []
      };
      items.push(item);
      fnBodies.push({ item, fullBody });
      continue;
    }

    const shm = lines[i].match(/(?:const|let|var)\s+(SH_|CH_|TAB_)([A-Z][A-Z0-9_]*)\s*=\s*(.+?);?$/);
    if (shm) {
      const cname = shm[1] + shm[2];
      const cDesc = `${shm[1] === 'CH_' ? 'Discord Channel ID' : 'Sheet Tab Constant'} "${cname}" configured at line ${i + 1}.`;
      items.push({
        id: 'const-' + cname,
        name: cname,
        kind: 'sheet_table',
        question: `Which Auto Pitcher workflows depend on ${cname}, and what breaks if its ID/tab name changes?`,
        source_pointer: `Auto Pitcher/Code.gs:${i + 1}`,
        raw_notes: cDesc,
        ai_explanation: cDesc,
        human_notes: '',
        projected_issues: [`Renaming or deleting ${cname} breaks all connected callers`],
        code_snippet: lines[i].trim(),
        helper_notes: `<strong>Constant Value:</strong> <code>${escapeHtml(shm[3].slice(0, 80))}</code>`,
        room_cluster: shm[1] === 'CH_' ? 'Discord Core' : 'Sheet Persistence',
        foreground_urgency: 1,
        edges: []
      });
    }
  }

  fnBodies.forEach(({ item, fullBody }) => {
    items.forEach(target => {
      if (target.id === item.id) return;
      const re = new RegExp(`\\b${target.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`);
      if (re.test(fullBody)) {
        if (!item.edges.includes(target.id)) item.edges.push(target.id);
        if (!target.edges.includes(item.id)) target.edges.push(item.id);
      }
    });
  });

  return items;
}

function ingestParsedAutoPitcherItems(root, targetProjectId = state.active_project_id) {
  const existing = {};
  getProjectNodes(targetProjectId).forEach(n => { existing[n.id] = n; });

  let added = 0;
  let upgraded = 0;
  for (const item of root) {
    const scopedId = targetProjectId === 'Auto_Pitcher' ? item.id : `${targetProjectId}::${item.id}`;
    const scopedEdges = (item.edges || []).map(e => targetProjectId === 'Auto_Pitcher' ? e : `${targetProjectId}::${e}`)
      .filter(e => !isDisjointLocked(scopedId, e));
    const cur = existing[scopedId] || existing[item.id];
    if (cur) {
      ensureV32NodeFields(cur);
      cur.project_id = targetProjectId;
      cur.ai_layer.source_pointer = item.source_pointer || cur.ai_layer.source_pointer;
      if (item.code_snippet) cur.ai_layer.code_snippet = item.code_snippet;
      if (item.helper_notes) cur.ai_layer.helper_notes = item.helper_notes;
      if (item.question && cur.question.startsWith('What is the purpose')) cur.question = item.question;
      if (item.ai_explanation && (!cur.ai_explanation || /^Function\s+\S+\(\)/i.test(cur.ai_explanation))) {
        cur.ai_explanation = item.ai_explanation;
      }
      if (Array.isArray(item.projected_issues)) {
        cur.projected_issues = Array.from(new Set([...(cur.projected_issues || []), ...item.projected_issues]));
      }
      if (cur.ai_layer.room_cluster === 'Auto Pitcher' && item.room_cluster) cur.ai_layer.room_cluster = item.room_cluster;
      if (/^Function\s+\S+\(\)\s*@\s*line\s+\d+$/i.test(cur.human_layer.raw_notes || '') || !cur.human_layer.raw_notes) {
        cur.human_layer.raw_notes = item.raw_notes;
      }
      cur.ai_layer.edges = Array.from(new Set([...(cur.ai_layer.edges || []), ...scopedEdges])).filter(e => !isDisjointLocked(cur.id, e));
      touchNodeSyncMeta(cur, 'human_node_inspector');
      upgraded++;
      continue;
    }

    const newNode = {
      id: scopedId,
      node_id: scopedId,
      project_id: targetProjectId,
      node_type: item.kind === 'function' ? 'code_unit' : 'task',
      raw_parent_id: null,
      type: item.kind === 'function' ? 'function' : 'sheet_table',
      question: item.question || '',
      ai_explanation: item.ai_explanation || item.raw_notes || '',
      human_notes: item.human_notes || '',
      projected_issues: Array.isArray(item.projected_issues) ? item.projected_issues : [],
      last_focused_at: Date.now() - 48 * 3600000,
      focus_count: 0,
      human_layer: {
        summary: item.name || item.raw_notes || `${targetProjectId} item`,
        raw_notes: item.raw_notes || item.source_pointer || `Local scan (${targetProjectId})`,
        spatial_pos: { x: 300 + Math.random() * 480, y: 220 + Math.random() * 320, z: 0 },
        manual_override_lock: false
      },
      ai_layer: {
        room_cluster: item.room_cluster || 'System & Tests',
        source_pointer: item.source_pointer,
        code_snippet: item.code_snippet || '',
        status: 'healthy',
        foreground_urgency: item.foreground_urgency || 1,
        helper_notes: item.helper_notes || `Local allowlisted scan (${targetProjectId})`,
        edges: scopedEdges,
        connector_alert: null
      }
    };
    ensureV32NodeFields(newNode);
    touchNodeSyncMeta(newNode, 'human_node_inspector');
    state.nodes.push(newNode);
    existing[newNode.id] = newNode;
    added++;
  }

  if (added || upgraded) {
    ensureAllNodesV32();
    evaluateProblemConnectors();
    evaluatePredictiveBlindSpots();
    syncState();
    autoOrganizeCanvasLayout();
  }
  showProjectScanBanner(`✅ Scanned <strong>${escapeHtml(targetProjectId)}</strong>: ${added} cards added, ${upgraded} updated.`, false);
}

async function onAutoPitcherFilePicked(event) {
  const files = Array.from((event.target && event.target.files) || []);
  if (!files.length) return;
  try {
    const texts = await Promise.all(files.map(f => f.text()));
    const items = parseAutoPitcherText(texts.join('\n\n'));
    ingestParsedAutoPitcherItems(items, state.active_project_id);
  } finally {
    event.target.value = '';
  }
}

function loadBuiltInPennySelfMap(silent = false) {
  const seed = [
    { id: 'fn-sendZoneAiChat', name: 'sendZoneAiChat', kind: 'function', source_pointer: 'target_penny/app_snapshot.js:1950', raw_notes: 'Handles Layer 1 plain-English chat with Penny, answers questions, and stages suggested fixes for human approval.', room_cluster: 'Layer 1 · Human Chat', code_snippet: 'async function sendZoneAiChat() { /* Layer 1 Chat & Staged Fix */ }', edges: ['fn-buildRoomsWikiHtml', 'fn-fetchAvailableGeminiModels'] },
    { id: 'fn-triggerGnosisSplit', name: 'triggerGnosisSplit', kind: 'function', source_pointer: 'target_penny/app_snapshot.js:1360', raw_notes: 'Turns messy Brain Dump notes into neat 1-by-1 suggestion cards while checking for duplicates.', room_cluster: 'Layer 1 · Human Chat', code_snippet: 'async function triggerGnosisSplit() { /* Brain Dump -> Staged Cards */ }', edges: ['fn-buildRoomsWikiHtml'] },
    { id: 'fn-buildRoomsWikiHtml', name: 'buildRoomsWikiHtml', kind: 'function', source_pointer: 'target_penny/app_snapshot.js:2380', raw_notes: 'Renders Layer 2 Plain-English Summary, Connected Parts, Risks, Your Decisions, and the Advanced Code/Sandbox drawer.', room_cluster: 'Layer 2 · AI Spec & Sync', code_snippet: 'function buildRoomsWikiHtml(node) { /* Layer 2 AI Understanding Card */ }', edges: ['fn-sendZoneAiChat', 'fn-mergeNodesLWWClient', 'fn-runZeroEgressSandboxForNode'] },
    { id: 'fn-mergeNodesLWWClient', name: 'mergeNodesLWWClient', kind: 'function', source_pointer: 'target_penny/app_snapshot.js:600', raw_notes: 'Compares timestamps across PC and Mobile so notes are never deleted and parallel edits open a side-by-side comparison card.', room_cluster: 'Layer 2 · AI Spec & Sync', code_snippet: 'function mergeNodesLWWClient(localNodes, serverNodes) { /* Zero-Deletion LWW Sync */ }', edges: ['fn-buildRoomsWikiHtml'] },
    { id: 'fn-scanActiveProjectCodebase', name: 'scanActiveProjectCodebase', kind: 'function', source_pointer: 'target_penny/app_snapshot.js:3500', raw_notes: 'Scans local project files safely (using port :3001 for Penny Self-Target or built-in map when offline) and places them on Layer 3.', room_cluster: 'Layer 3 · Project Map', code_snippet: 'async function scanActiveProjectCodebase() { /* Layer 3 File Scanner */ }', edges: ['fn-buildRoomsWikiHtml', 'fn-runZeroEgressSandboxForNode'] },
    { id: 'fn-runZeroEgressSandboxForNode', name: 'runZeroEgressSandboxForNode', kind: 'function', source_pointer: 'target_penny/app_snapshot.js:3960', raw_notes: 'Runs isolated tests on code functions with all internet calls blocked, staging any AI fix for your explicit click.', room_cluster: 'Sandbox & Security', code_snippet: 'async function runZeroEgressSandboxForNode(nodeId) { /* Zero-Egress Test Runner */ }', edges: ['fn-buildRoomsWikiHtml', 'fn-fetchAvailableGeminiModels'] },
    { id: 'fn-fetchAvailableGeminiModels', name: 'fetchAvailableGeminiModels', kind: 'function', source_pointer: 'target_penny/app_snapshot.js:226', raw_notes: 'Queries Google Gemini API for your live list of available models to populate the Fast and Strong selectors.', room_cluster: 'Gemini Models', code_snippet: 'async function fetchAvailableGeminiModels() { /* Live Model Discovery */ }', edges: ['fn-sendZoneAiChat', 'fn-runZeroEgressSandboxForNode'] }
  ];
  ingestParsedAutoPitcherItems(seed, 'Penny_Self_Target');
  const projNodes = getProjectNodes('Penny_Self_Target');
  if (projNodes.length) {
    state.active_focus = projNodes[0].id;
    state.zone_pinned_id = projNodes[0].id;
  }
  renderAll();
  if (!silent) {
    showProjectScanBanner('✅ Loaded built-in <strong>Penny Project</strong> 3-Layer map! (Run <code>Start_Penny.bat</code> anytime to scan live disk files on port :3001.)', false);
  }
}

// Local-Only Allowlisted Project Scanner (enforces DOGFOOD_GUARD :3001 for Penny_Self_Target + friendly offline fallback)
async function scanActiveProjectCodebase() {
  const pid = state.active_project_id || 'Auto_Pitcher';
  const btn = document.getElementById('btn_scan_project') || document.querySelector('#canvas_quick_ingest button[onclick*="scanActiveProjectCodebase"]');
  if (window.location.protocol === 'file:' && pid !== 'Penny_Self_Target') {
    const picker = document.getElementById('autopitcher_file_picker');
    if (picker) picker.click();
    return;
  }

  const baseUrl = getServerBaseUrl(pid);
  if (btn) btn.textContent = '🔍 Scanning...';
  try {
    const r = await fetch(`${baseUrl}/scan-project?project_id=${encodeURIComponent(pid)}`);
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
    const items = data.code ? parseAutoPitcherText(data.code) : (data.nodes || []);
    ingestParsedAutoPitcherItems(items, pid);
  } catch (err) {
    console.warn('[Scan Fallback]', err.message);
    if (pid === 'Penny_Self_Target') {
      loadBuiltInPennySelfMap(true);
      showProjectScanBanner('🟡 Safe Clone (:3001) isn\'t running yet — loaded the built-in <strong>Penny Project</strong> map! Double-click <code>Start_Penny.bat</code> for live disk scanning, or pick files manually.', false);
    } else {
      showProjectScanBanner('🟡 Local server (:3000) isn\'t running — select your project files from your computer, or double-click <code>Start_Penny.bat</code>.', false);
      const picker = document.getElementById('autopitcher_file_picker');
      if (picker) picker.click();
    }
  } finally {
    if (btn) btn.textContent = '🔍 Scan Project Files';
  }
}

function scanAutoPitcherCodebase() {
  return scanActiveProjectCodebase();
}

// V3.3.0 Human-Readable Briefing Export: (1) Project Overview, (2) Completed & Approved (✅), (3) Remaining Priorities (🎯 Top 3)
function exportMasterBlueprint() {
  const projNodes = getProjectNodes();
  const rooms = Array.from(new Set(projNodes.map(n => n.ai_layer?.room_cluster || 'General')));
  const completedNodes = projNodes.filter(n => computeLiveUrgency(n).score === 1 || n.resolved === true);
  const remainingNodes = projNodes
    .filter(n => !completedNodes.includes(n) && !n.is_theoretical_reference && !n.skipped && computeLiveUrgency(n).score > 2)
    .sort((a, b) => computeLiveUrgency(b).effectivePriority - computeLiveUrgency(a).effectivePriority);

  const cleanOneLine = (str, maxLen = 160) =>
    String(str || '')
      .replace(/```[\s\S]*?```/g, '')
      .replace(/🎯\s*Project Goal:[\s\S]*/i, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, maxLen);

  const rootNode = projNodes.find(n => !n.raw_parent_id && (n.ai_explanation || '').trim()) || projNodes[0];
  const rootSummary = rootNode
    ? String(rootNode.ai_explanation || rootNode.human_layer?.summary || '')
        .replace(/🎯\s*Project Goal:[\s\S]*/i, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 320)
    : 'Local-first cognitive workspace and modular project map.';

  const sb = [];
  sb.push(`# 📋 Project Briefing: ${state.active_project_id || 'Auto_Pitcher'}`);
  sb.push('');

  sb.push('## (1) Project Overview');
  sb.push(`${rootSummary}`);
  sb.push(`- **Active Scope:** ${projNodes.length} card(s) across ${rooms.length} room(s) (${completedNodes.length} completed · ${remainingNodes.length} remaining).`);
  sb.push('');

  sb.push('## (2) Completed & Approved (✅)');
  if (completedNodes.length) {
    completedNodes.forEach(n => {
      const title = humanizeSymbolName(n.human_layer?.summary || n.id);
      const rawLines = ((n.cognitive && n.cognitive.human_intent_notes) || []).length
        ? n.cognitive.human_intent_notes
        : String(n.human_notes || '').split(/\n+/);
      const approvedLine = rawLines.find(l => /✅\s*Approved/i.test(l)) || rawLines.find(l => !/^🎯\s*Project Goal:/i.test(l)) || n.ai_explanation || 'Approved';
      const cleanedRule = cleanOneLine(String(approvedLine).replace(/^✅\s*Approved\s*(Rule|Fix)?:\s*/i, ''), 170);
      sb.push(`- ✅ **${title}**: ${cleanedRule || 'Completed and verified.'}`);
    });
  } else {
    sb.push('- None yet — approve a staged fix in Layer 1 to mark items completed.');
  }
  sb.push('');

  sb.push('## (3) Remaining Priorities (🎯 Top 3)');
  const top3 = remainingNodes.slice(0, 3);
  if (top3.length) {
    top3.forEach((n, idx) => {
      const urg = computeLiveUrgency(n);
      const title = humanizeSymbolName(n.human_layer?.summary || n.id);
      const qText = (n.question || (n.cognitive && n.cognitive.active_question) || (n.projected_issues || [])[0] || n.ai_explanation || 'Needs review').trim();
      sb.push(`${idx + 1}. 🎯 **${title}** [${urg.icon} ${urg.score}/10 · ${n.ai_layer?.room_cluster || 'General'}] — ${cleanOneLine(qText, 160)}`);
    });
  } else {
    sb.push('- 🎉 All cards are completed or parked!');
  }

  const text = sb.join('\n');
  navigator.clipboard.writeText(text).then(() => {
    if (typeof showProjectScanBanner === 'function') {
      showProjectScanBanner('✅ Clean Summary Copied to Clipboard!', false);
    }
  }).catch(() => {
    const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'penny-project-briefing.md';
    a.click();
    URL.revokeObjectURL(url);
    if (typeof showProjectScanBanner === 'function') {
      showProjectScanBanner('✅ Clean Summary Downloaded as penny-project-briefing.md!', false);
    }
  });
}

async function exportRunnableClone() {
  const now = new Date();
  const pad = n => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}`;
  const filename = `penny_clone_v3.2.5_${stamp}.html`;

  let htmlSrc = '';
  let cssSrc = '';
  let jsSrc = '';
  try {
    const [rHtml, rCss, rJs] = await Promise.all([
      fetch('./index.html').then(r => r.ok ? r.text() : ''),
      fetch('./styles.css').then(r => r.ok ? r.text() : ''),
      fetch('./app.js').then(r => r.ok ? r.text() : '')
    ]);
    htmlSrc = rHtml;
    cssSrc = rCss;
    jsSrc = rJs;
  } catch (_) {}

  if (!htmlSrc) {
    htmlSrc = '<!DOCTYPE html>\n' + document.documentElement.outerHTML;
  }
  if (!cssSrc) {
    cssSrc = Array.from(document.styleSheets || []).map(ss => {
      try { return Array.from(ss.cssRules || []).map(r => r.cssText).join('\n'); } catch (_) { return ''; }
    }).join('\n');
  }

  const embeddedState = JSON.stringify({ nodes: state.nodes || [], active_project_id: state.active_project_id || 'Auto_Pitcher' });
  const safeScriptClose = s => String(s || '').replace(/<\/script>/gi, '<\\/script>');

  let bundle = htmlSrc
    .replace(/<link[^>]*href=["']styles\.css["'][^>]*>/i, `<style>\n/* === MODULE: styles.css === */\n${cssSrc}\n</style>`)
    .replace(/<script[^>]*src=["']app\.js["'][^>]*><\/script>/i, () =>
      `<script>\n/* === EMBEDDED_GRAPH_STATE === */\nwindow.__PENNY_EMBEDDED_STATE__ = ${embeddedState};\n/* === MODULE: app.js === */\n${safeScriptClose(jsSrc)}\n</script>`
    );

  const blob = new Blob([bundle], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
// Non-destructive safe delete: removes only nodeId & direct edge refs without touching neighbor rules/cards
function deleteNodeSafely(nodeId) {
  const target = state.nodes.find(n => n.id === nodeId);
  if (target) {
    const snap = JSON.parse(JSON.stringify(target));
    snap._deletedAt = new Date().toISOString();
    state.lastDeletedNodeSnapshot = snap;
    if (!Array.isArray(state.deletedArchive)) state.deletedArchive = [];
    state.deletedArchive.unshift(snap);
    if (state.deletedArchive.length > 25) state.deletedArchive.length = 25;
    try { localStorage.setItem('exocortex_deleted_archive', JSON.stringify(state.deletedArchive)); } catch (e) {}
    if (!Array.isArray(state.global_audit_ledger)) state.global_audit_ledger = [];
    state.global_audit_ledger.unshift({
      receiptId: 'rcpt-' + Date.now().toString(36) + '-' + Math.random().toString(36).substring(2, 6),
      ts: snap._deletedAt,
      userId: state.user_id || 'penny',
      displayName: state.display_name || state.user_id || 'penny',
      action: 'delete',
      summary: `Deleted "${target.human_layer?.summary || target.id}"`,
      nodeId: target.id,
      nodeTitle: target.human_layer?.summary || target.id,
      projectId: target.project_id || state.active_project_id,
      prevSnapshot: snap
    });
    try { localStorage.setItem('exocortex_audit_ledger', JSON.stringify(state.global_audit_ledger.slice(0, 40))); } catch (_) {}
    renderAuditLedgerPanel();
  }

  markNodeDeletedId(nodeId);
  state.nodes = state.nodes.filter(n => n.id !== nodeId);
  state.staging_nodes = (state.staging_nodes || []).filter(n => n.id !== nodeId);

  state.nodes.forEach(n => {
    if (n.raw_parent_id === nodeId) n.raw_parent_id = null;
    if (Array.isArray(n.inputs_from)) n.inputs_from = n.inputs_from.filter(e => e !== nodeId);
    if (Array.isArray(n.outputs_to)) n.outputs_to = n.outputs_to.filter(e => e !== nodeId);
    if (Array.isArray(n.human_bridges)) n.human_bridges = n.human_bridges.filter(e => e !== nodeId);
    if (n.topology) {
      if (Array.isArray(n.topology.inputs_from)) n.topology.inputs_from = n.topology.inputs_from.filter(e => e !== nodeId);
      if (Array.isArray(n.topology.outputs_to)) n.topology.outputs_to = n.topology.outputs_to.filter(e => e !== nodeId);
    }
    if (n.ai_layer && Array.isArray(n.ai_layer.edges)) {
      n.ai_layer.edges = n.ai_layer.edges.filter(e => e !== nodeId);
    }
    if (n.human_layer && Array.isArray(n.human_layer.human_verified_edges)) {
      n.human_layer.human_verified_edges = n.human_layer.human_verified_edges.filter(e => e !== nodeId);
    }
  });

  const remaining = getProjectNodes();
  const nextId = remaining.length > 0 ? remaining[0].id : null;
  if (state.active_focus === nodeId || state.activeFocusNodeId === nodeId) {
    state.active_focus = nextId;
    state.activeFocusNodeId = nextId;
  }
  if (state.zone_pinned_id === nodeId) {
    state.zone_pinned_id = state.activeFocusNodeId || nextId;
    if (state.zone_pinned_id) {
      localStorage.setItem('exocortex_zone_pinned_id', state.zone_pinned_id);
    } else {
      localStorage.removeItem('exocortex_zone_pinned_id');
    }
  }

  evaluateProblemConnectors();
  if (state.activeFocusNodeId) resolveFocusConnectors(state.activeFocusNodeId);
  indexDocumentMemorySections(state.nodes);
  stepWebAiLayout('graph_mutated', { skipRender: true });
  renderAll();
}

function restoreLastDeletedNode() {
  const snap = state.lastDeletedNodeSnapshot;
  if (!snap) return;
  const set = getDeletedNodeIdsSet();
  set.delete(snap.id);
  try { localStorage.setItem('exocortex_deleted_ids', JSON.stringify(Array.from(set))); } catch (e) {}
  delete snap._deletedAt;
  if (!state.nodes.some(n => n.id === snap.id)) {
    state.nodes.push(snap);
  }
  state.lastDeletedNodeSnapshot = null;
  evaluateProblemConnectors();
  syncState();
  renderAll();
}

// Delete canvas card (alias to safe non-cascading delete)
function deleteCanvasNode(id) {
  return deleteNodeSafely(id);
}

// Remove one bidirectional edge and re-evaluate problem connectors
function unlinkNodes(nodeId, edgeId) {
  const node = state.nodes.find(n => n.id === nodeId);
  const target = state.nodes.find(n => n.id === edgeId);
  if (!node || !target) return;

  if (node.ai_layer.edges) node.ai_layer.edges = node.ai_layer.edges.filter(e => e !== edgeId);
  if (target.ai_layer.edges) target.ai_layer.edges = target.ai_layer.edges.filter(e => e !== nodeId);

  if (node.human_layer.human_verified_edges) {
    node.human_layer.human_verified_edges = node.human_layer.human_verified_edges.filter(e => e !== edgeId);
  }
  if (target.human_layer.human_verified_edges) {
    target.human_layer.human_verified_edges = target.human_layer.human_verified_edges.filter(e => e !== nodeId);
  }

  evaluateProblemConnectors();
  indexDocumentMemorySections(state.nodes);
  stepWebAiLayout('graph_mutated', { skipRender: true });
  renderAll();
}

// Update room cluster and refresh helper notes
function updateNodeRoom(id, newRoom) {
  const node = state.nodes.find(n => n.id === id);
  if (!node) return;

  const oldRoom = node.ai_layer.room_cluster;
  node.ai_layer.room_cluster = newRoom || 'Unclustered';

  evaluateProblemConnectors();
  syncState();
  renderAll();
  if (newRoom !== oldRoom) {
    adaptNodeContext(node, null);
  }
}

// Live Gemini RAG Re-Cluster Pass for unlocked nodes
async function aiReorganizeBoard() {
  const apiKey = getEffectiveGeminiKey();
  if (!apiKey) {
    autoOrganizeCanvasLayout();
    return;
  }

  const btn = document.querySelector('#canvas_quick_ingest button[onclick*="aiReorganizeBoard"]');
  if (btn) btn.textContent = '🧠 Re-Cluster...';

  try {
    const compactNodes = getProjectNodes().map(n => ({
      id: n.id,
      summary: n.human_layer.summary,
      raw_notes: (n.human_layer.raw_notes || '').slice(0, 160),
      room_cluster: n.ai_layer.room_cluster,
      foreground_urgency: n.ai_layer.foreground_urgency,
      status: n.ai_layer.status,
      locked: !!n.human_layer.manual_override_lock
    }));

    const prompt = `You are the Exocortex Spatial RAG Organizer. Active focus ID: "${state.active_focus || ''}".
Re-evaluate all nodes and group related ideas into clean room_clusters, assign foreground_urgency (3 = critical/active focus context, 2 = relevant same-domain, 1 = low-importance/tangent for outer orbit), and assign semantic edges (related node IDs).
Return strict JSON: {"recluster":[{"id":"...","room_cluster":"...","foreground_urgency":1,"edges":["..."]}]}
Nodes: ${JSON.stringify(compactNodes)}`;

    const resp = await fetch(getGeminiEndpoint('fast'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-goog-api-key': apiKey
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.25, responseMimeType: 'application/json' }
      })
    });

    const text = await resp.text();
    if (!resp.ok) {
      showGeminiError(resp.status, text.slice(0, 120));
      throw new Error('Gemini Re-cluster failed: ' + text.slice(0, 120));
    }

    dismissGeminiError();
    updateGeminiKeyStatusUI(true);

    const json = JSON.parse(text);
    const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
    const root = JSON.parse(rawText);
    const list = Array.isArray(root.recluster) ? root.recluster : [];

    const byId = {};
    state.nodes.forEach(n => { byId[n.id] = n; });

    for (const item of list) {
      const node = byId[item.id];
      if (!node || node.human_layer.manual_override_lock) continue;
      if (item.room_cluster) node.ai_layer.room_cluster = item.room_cluster;
      if ([1, 2, 3].includes(item.foreground_urgency)) node.ai_layer.foreground_urgency = item.foreground_urgency;
      const cleanEdges = (item.edges || []).map(id => String(id).trim()).filter(id => id !== node.id && byId[id] && !isDisjointLocked(node.id, id));
      node.ai_layer.edges = Array.from(new Set(cleanEdges));
      cleanEdges.forEach(eid => {
        if (!byId[eid].ai_layer.edges) byId[eid].ai_layer.edges = [];
        if (!byId[eid].ai_layer.edges.includes(node.id)) byId[eid].ai_layer.edges.push(node.id);
      });
    }

    autoOrganizeCanvasLayout();
  } catch (err) {
    console.error('[AI Re-Cluster Error]', err);
    alert('AI Re-Cluster failed: ' + err.message);
  } finally {
    if (btn) btn.textContent = '🧠 AI Re-Cluster';
  }
}


// === V3.2 / V3.2.1 ENGINE MODULES ===

function resolveDeviceConflict(nodeId, choice) {
  const node = state.nodes.find(n => n.id === nodeId);
  if (!node || !node.sync_meta || !node.sync_meta.conflict_copy) return;
  const cc = node.sync_meta.conflict_copy;
  if (choice === 'keep_server') {
    if (cc.summary) node.human_layer.summary = cc.summary;
    if (cc.human_notes !== undefined) node.human_notes = cc.human_notes;
    if (cc.raw_notes !== undefined) node.human_layer.raw_notes = cc.raw_notes;
    if (cc.code_snippet !== undefined) node.ai_layer.code_snippet = cc.code_snippet;
  } else if (choice === 'merge_notes') {
    const merged = [node.human_notes || '', cc.human_notes || cc.raw_notes || ''].filter(Boolean).join('\n---\n');
    node.human_notes = merged;
    node.cognitive.human_intent_notes = merged.split(/\n+/).filter(Boolean);
  }
  node.sync_meta.conflict_copy = null;
  node.verify_emotion.status = 'NEEDS_HUMAN';
  node.verify_emotion.urgency = 1;
  node.ai_layer.foreground_urgency = 1;
  touchNodeSyncMeta(node, 'human_node_inspector');
  node.verify_emotion.receipts_ledger.push({
    ts: new Date().toISOString(), actor: 'human', trigger: 'DEVICE_CONFLICT_RESOLVED', diff: choice, blast_radius: [node.id]
  });
  syncState();
  renderAll();
}

function HARD_SEVER_COMMAND(idOrGroupA, idOrGroupB) {
  const listA = Array.isArray(idOrGroupA) ? idOrGroupA : [idOrGroupA];
  const listB = Array.isArray(idOrGroupB) ? idOrGroupB : [idOrGroupB];

  listA.forEach(idA => {
    listB.forEach(idB => {
      if (!idA || !idB || idA === idB) return;
      const nodeA = state.nodes.find(n => n.id === idA);
      const nodeB = state.nodes.find(n => n.id === idB);

      [nodeA, nodeB].forEach((n, idx) => {
        const otherId = idx === 0 ? idB : idA;
        if (!n) return;
        ensureV32NodeFields(n);
        n.ai_layer.edges = (n.ai_layer.edges || []).filter(e => e !== otherId);
        n.topology.inputs_from = (n.topology.inputs_from || []).filter(e => e !== otherId);
        n.topology.outputs_to = (n.topology.outputs_to || []).filter(e => e !== otherId);
        n.topology.human_bridges = (n.topology.human_bridges || []).filter(b => b.target_id !== otherId);
        if (n.human_layer.human_verified_edges) {
          n.human_layer.human_verified_edges = n.human_layer.human_verified_edges.filter(e => e !== otherId);
        }
        if (!n.topology.disjoint_locks.includes(otherId)) n.topology.disjoint_locks.push(otherId);
        touchNodeSyncMeta(n, 'human_node_inspector');
      });

      state.staging_nodes = (state.staging_nodes || []).filter(s =>
        !((s.id === idA && s.raw_parent_id === idB) || (s.id === idB && s.raw_parent_id === idA))
      );
      state.ghost_edges = (state.ghost_edges || []).filter(g =>
        !((g.from === idA && g.to === idB) || (g.from === idB && g.to === idA))
      );
    });
  });

  detectConflictClusters();
  evaluateProblemConnectors();
  syncState();
  renderAll();
}

function toggleWhatIfBridgeMode() {
  state.what_if_bridge_active = !state.what_if_bridge_active;
  const sel = document.getElementById('what_if_target_project');
  if (sel) state.what_if_target_project = sel.value;
  const btn = document.getElementById('btn_what_if_bridge');
  if (btn) {
    btn.textContent = state.what_if_bridge_active ? '👻 Preview Connections: ON' : '👻 Preview Connections: OFF';
    btn.classList.toggle('active', state.what_if_bridge_active);
  }
  if (state.what_if_bridge_active) runWhatIfBridgeScan();
  else state.ghost_edges = [];
  renderWebView();
}

function runWhatIfBridgeScan(projectA = state.active_project_id, projectB) {
  const sel = document.getElementById('what_if_target_project');
  const targetB = projectB || (sel ? sel.value : state.what_if_target_project);
  state.what_if_target_project = targetB;
  if (!targetB || projectA === targetB) { state.ghost_edges = []; return []; }
  const nodesA = getProjectNodes(projectA);
  const nodesB = getProjectNodes(targetB);
  const ghosts = [];

  nodesA.forEach(a => {
    ensureV32NodeFields(a);
    const sigA = `${a.human_layer.summary} ${a.human_layer.raw_notes || ''} ${a.ai_layer.code_snippet || ''} ${(a.verify_emotion.locked_assertions || []).join(' ')}`
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
    const tokensA = new Set(sigA.split(/\W+/).filter(w => w.length > 4));
    nodesB.forEach(b => {
      ensureV32NodeFields(b);
      if (isDisjointLocked(a.id, b.id)) return;
      const sigB = `${b.human_layer.summary} ${b.human_layer.raw_notes || ''} ${b.ai_layer.code_snippet || ''} ${(b.verify_emotion.locked_assertions || []).join(' ')}`
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
      let overlap = 0;
      tokensA.forEach(t => { if (sigB.includes(t)) overlap++; });
      if (overlap >= 2) ghosts.push({ from: a.id, to: b.id, reason: `I/O match (${overlap})` });
    });
  });

  state.ghost_edges = ghosts;
  return ghosts;
}

function toggleExplainMode() {
  state.explain_mode = !state.explain_mode;
  const btn = document.getElementById('btn_explain_mode');
  if (btn) {
    btn.textContent = '💬 Explain';
    btn.classList.toggle('active', state.explain_mode);
    btn.classList.toggle('explain-mode-active', state.explain_mode);
  }
}

async function runGraphExplainer(queryText) {
  const projNodes = getProjectNodes();
  const node = projNodes.find(n => n.id === state.zone_pinned_id) || projNodes.find(n => n.id === state.active_focus) || projNodes[0];
  if (!node) return;
  ensureV32NodeFields(node);

  const roomNodes = projNodes.filter(n => n.ai_layer.room_cluster === node.ai_layer.room_cluster);
  const oneHopNodes = (node.ai_layer.edges || []).map(eid => projNodes.find(n => n.id === eid)).filter(Boolean);
  const apiKey = getEffectiveGeminiKey();

  const attachments = (state.pending_attachments || []).slice();
  if (attachments.length) {
    state.pending_attachments = [];
    renderPendingAttachments();
  }

  if (!Array.isArray(node.chat_history)) node.chat_history = [];
  node.chat_history.push({
    role: 'user',
    text: `[Explain Mode] ${queryText}`,
    images: attachments.filter(a => a.kind === 'image').map(a => a.dataUrl),
    files: attachments.filter(a => a.kind === 'text').map(a => a.name)
  });

  let explanation = '';
  if (apiKey) {
    if (typeof setChatProcessingState === 'function') setChatProcessingState(true, 'Explaining focus...');
    try {
      const prompt = `Graph Explainer Mode (STRICT: explain in plain English, do NOT create new nodes).
Room "${node.ai_layer.room_cluster}" (${roomNodes.length} nodes): ${roomNodes.map(r => r.human_layer.summary).join(', ')}
Active Node: ${node.human_layer.summary} — ${node.ai_explanation || node.human_layer.raw_notes}
1-Hop Edges: ${oneHopNodes.map(h => `${h.human_layer.summary} (${h.ai_explanation || h.human_layer.raw_notes})`).join(' | ') || 'None'}
User Question: "${queryText}"
Respond in 3-5 clear sentences.`;
      const parts = buildGeminiPartsWithAttachments(prompt, attachments);
      const resp = await fetch(getGeminiEndpoint('fast'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-goog-api-key': apiKey },
        body: JSON.stringify({ contents: [{ parts }], generationConfig: { temperature: 0.2 } })
      });
      if (resp.ok) {
        const data = await resp.json();
        explanation = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
      }
    } catch (e) { console.warn('[Explainer fallback]', e.message); }
    finally {
      if (typeof setChatProcessingState === 'function') setChatProcessingState(false);
    }
  }
  if (!explanation) {
    explanation = `🧠 [Explainer · 0 Nodes Spawned] "${humanizeSymbolName(node.human_layer.summary)}" sits in room "${node.ai_layer.room_cluster}" (${roomNodes.length} cards) and connects directly to ${oneHopNodes.length ? oneHopNodes.map(h => humanizeSymbolName(h.human_layer.summary)).join(', ') : 'no 1-hop neighbors'}. Purpose: ${node.human_layer.raw_notes || node.ai_explanation || 'No summary yet.'}`;
  }

  node.cognitive.ai_understanding = explanation;
  node.ai_explanation = explanation;
  node.chat_history.push({ role: 'ai', text: explanation, pseudocode: '', staged_fix: '' });
  touchNodeSyncMeta(node, 'human_zone_input');
  syncState();
  renderPinnedZoneCard();
  if (typeof renderV36BottomRightCapture === 'function') renderV36BottomRightCapture();
  renderRoomsWikiCard();
}

function updateLockedAssertions(nodeId, rawLines) {
  const node = state.nodes.find(n => n.id === nodeId);
  if (!node) return;
  ensureV32NodeFields(node);
  node.verify_emotion.locked_assertions = String(rawLines || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  touchNodeSyncMeta(node, 'human_node_inspector');
  syncState();
}

function getNodeLocCount(node) {
  const code = (node && node.ai_layer && node.ai_layer.code_snippet) || '';
  return code ? code.split(/\r?\n/).length : 0;
}

function dagSortLeafZero(projectNodes) {
  const nodes = (projectNodes || []).slice();
  const byId = new Map(nodes.map(n => [n.id, n]));
  const visited = new Set();
  const order = [];
  const visit = (n, stack = new Set()) => {
    if (!n || visited.has(n.id) || stack.has(n.id)) return;
    stack.add(n.id);
    const deps = (n.topology && n.topology.outputs_to) || [];
    deps.forEach(did => { if (byId.has(did)) visit(byId.get(did), stack); });
    stack.delete(n.id);
    visited.add(n.id);
    order.push(n);
  };
  const rankNode = (n) => {
    const outDeg = n.topology?.outputs_to?.length || 0;
    const loc = getNodeLocCount(n);
    const inTargetWindow = (outDeg === 0 && loc >= 15 && loc <= 50) ? 0 : 1;
    return outDeg * 10 + inTargetWindow;
  };
  nodes.sort((a, b) => rankNode(a) - rankNode(b)).forEach(n => visit(n));
  return order;
}

function toggleCompilerRawAnchors(checked) {
  state.compiler_include_raw_anchors = !!checked;
  openProjectCompilerModal();
}

function isRawAnchorForCompiler(n) {
  if (!n) return true;
  if (n.node_type === 'raw_anchor') return true;
  const room = (n.ai_layer?.room_cluster || n.room_cluster || '').trim();
  return room === 'Raw Anchors';
}

function cleanCompilerText(raw, maxLen = 300) {
  const s = String(raw || '')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/🎯\s*Project Goal:\s*\[EXOCORTEX:[\s\S]*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return '';
  return s.length > maxLen ? s.slice(0, maxLen) + '...' : s;
}

function compileApprovedRulesIntoCode() {
  const projNodes = getProjectNodes().filter(n => state.compiler_include_raw_anchors || !isRawAnchorForCompiler(n));
  let compiledCount = 0;
  projNodes.forEach((node, idx) => {
    const rawLines = ((node.cognitive && node.cognitive.human_intent_notes) || []).length
      ? node.cognitive.human_intent_notes
      : String(node.human_notes || node.ai_explanation || '').split(/\n+/);
    const cleanLines = rawLines
      .map(l => cleanCompilerText(l, 220))
      .filter(Boolean);
    if (!cleanLines.length) return;
    const fnName = (node.human_layer?.summary || `ruleModule_${idx + 1}`)
      .replace(/[^a-zA-Z0-9_]/g, '_')
      .replace(/^([0-9])/, '_$1');
    if (!node.ai_layer.code_snippet || node.ai_layer.code_snippet.startsWith('// Implementation based on:') || node.ai_layer.code_snippet.startsWith('// [Pending Rule Compilation')) {
      const ruleComments = cleanLines.slice(0, 6).map(l => `  // ${l}`).join('\n');
      node.ai_layer.code_snippet = `function ${fnName || 'compiledRule_' + (idx + 1)}(ctx = {}) {\n${ruleComments}\n  return { ok: true, module: '${fnName}', timestamp: Date.now() };\n}`;
      compiledCount++;
    }
  });
  syncState();
  openProjectCompilerModal();
  const statusEl = document.getElementById('compiler_test_status');
  if (statusEl) {
    statusEl.innerHTML = `✅ Compiled ${compiledCount} approved rule card(s) into runnable JS functions.`;
    statusEl.style.color = 'var(--success)';
  }
}

// V3.6 Phase C: Graduated Lean Status Badges + Tri-Modal Bidirectional Sync
function getLeanStatusBadgeHtml(node) {
  ensureV32NodeFields(node);
  const st = node.tri_modal?.lean_status || 'na';
  if (st === 'verified') return '<span class="lean-badge lean-verified" style="background:#ECFDF5;color:#065F46;border:1px solid #10B98155;padding:1px 6px;border-radius:999px;font-size:0.62rem;font-weight:700;">🟢 Lean Verified</span>';
  if (st === 'ai_logic_contradicts') return '<span class="lean-badge lean-contradicts" style="background:#FEF2F2;color:#991B1B;border:1px solid #EF444455;padding:1px 6px;border-radius:999px;font-size:0.62rem;font-weight:700;">🔴 AI Logic Contradicts</span>';
  if (st === 'lean_logic_fail') return '<span class="lean-badge lean-fail" style="background:#FFF1F2;color:#BE123C;border:1px solid #F43F5E55;padding:1px 6px;border-radius:999px;font-size:0.62rem;font-weight:700;">🟠 Lean Logic Fail</span>';
  if (st === 'draft') return '<span class="lean-badge lean-draft" style="background:#FEF3C7;color:#92400E;border:1px solid #F59E0B55;padding:1px 6px;border-radius:999px;font-size:0.62rem;font-weight:700;">🟡 Lean Draft/Unchecked</span>';
  return '<span class="lean-badge lean-na" style="background:#F1F5F9;color:#475569;border:1px solid #CBD5E1;padding:1px 6px;border-radius:999px;font-size:0.62rem;font-weight:700;">⚪ N/A</span>';
}

function syncNodeTriModalLogic(node, opts = {}) {
  if (!node) return;
  ensureV32NodeFields(node);
  if (opts.foldLatestChat) {
    const pendingFix = (node.suggested_fix || '').trim();
    if (pendingFix) {
      const ruleEntry = `✅ Approved Rule: ${pendingFix}`;
      if (!String(node.human_notes || '').includes(pendingFix)) {
        node.human_notes = node.human_notes ? `${node.human_notes.trim()}\n${ruleEntry}` : ruleEntry;
      }
      node.suggested_fix = '';
    } else if (Array.isArray(node.chat_history) && node.chat_history.length) {
      const lastUser = node.chat_history.slice().reverse().find(m => m.role === 'user' && String(m.text || '').trim());
      const ans = lastUser ? String(lastUser.text || '').trim() : '';
      if (ans && ans.length > 3 && !/^(yes|ok|okay|sure|yep|done)$/i.test(ans) && !String(node.human_notes || '').includes(ans)) {
        const noteEntry = `• ${ans}`;
        node.human_notes = node.human_notes ? `${node.human_notes.trim()}\n${noteEntry}` : noteEntry;
      }
    }
  }
  const humanText = String(node.human_notes || node.tri_modal.human_text || node.human_layer?.raw_notes || '').trim();
  node.tri_modal.human_text = humanText;
  node.cognitive.human_intent_notes = humanText ? humanText.split(/\n+/).filter(Boolean) : [];

  const title = humanizeSymbolName(node.human_layer?.summary || node.id);
  const pseudo = String(node.pseudocode || '').trim();
  const rules = node.cognitive.human_intent_notes.slice(-2).map(l => l.replace(/^[•✅\s]+/, '').trim()).filter(Boolean);
  const leanDefs = (String(node.tri_modal.lean_code || '').match(/(?:theorem|def|lemma|structure|inductive)\s+[A-Za-z0-9_']+/g) || []).slice(0, 4);
  const parts = [];
  if (pseudo) parts.push(`Logic: ${pseudo}`);
  if (rules.length) parts.push(`Rules: ${rules.join(' | ')}`);
  else if (opts.aiSummaryHint) parts.push(String(opts.aiSummaryHint).trim().slice(0, 260));
  else if (node.ai_explanation) parts.push(String(node.ai_explanation).trim().slice(0, 260));
  if (leanDefs.length) parts.push(`Lean: [${leanDefs.join(', ')}]`);

  const nextAiLogic = parts.filter(Boolean).join(' || ') || synthesizeAiLogicBridge(humanText, node.tri_modal.lean_code, title);
  node.tri_modal.ai_logic = nextAiLogic;
  node.cognitive.ai_understanding = node.ai_explanation || nextAiLogic;
  node.tri_modal.last_sync_dir = 'human_to_ai';
}

function synthesizeAiLogicBridge(humanText, leanCode, title = '') {
  const h = String(humanText || '').trim();
  const l = String(leanCode || '').trim();
  const hPart = h ? `Intent: ${h.slice(0, 260)}` : '';
  const defs = (l.match(/(?:theorem|def|lemma|structure|inductive)\s+[A-Za-z0-9_']+/g) || []).slice(0, 4);
  const lPart = defs.length ? `Formal symbols: [${defs.join(', ')}]` : (l ? `Lean spec (${l.length} chars)` : '');
  return [title ? `[${title}]` : '', hPart, lPart].filter(Boolean).join(' | ');
}

function onTriModalHumanTextEdit(nodeId, newHumanText) {
  const node = state.nodes.find(n => n.id === nodeId);
  if (!node) return;
  ensureV32NodeFields(node);
  const txt = String(newHumanText || '');
  node.tri_modal.human_text = txt;
  node.human_notes = txt;
  node.human_layer.raw_notes = txt;
  node.tri_modal.ai_logic = synthesizeAiLogicBridge(txt, node.tri_modal.lean_code, node.human_layer?.summary);
  node.ai_explanation = node.tri_modal.ai_logic;
  node.cognitive.ai_understanding = node.tri_modal.ai_logic;
  if (node.tri_modal.lean_code && node.tri_modal.lean_code.trim()) node.tri_modal.lean_status = 'draft';
  node.tri_modal.last_sync_dir = 'human_to_ai';
  computeLiveUrgency(node);
  touchNodeSyncMeta(node, 'human_node_inspector');
  syncState();
  renderAll();
}

function onTriModalLeanCodeEdit(nodeId, newLeanCode) {
  const node = state.nodes.find(n => n.id === nodeId);
  if (!node) return;
  ensureV32NodeFields(node);
  if (node.lean_locked) {
    renderRoomsWikiCard();
    return;
  }
  const code = String(newLeanCode || '');
  node.tri_modal.lean_code = code;
  node.lean_code = code;
  node.tri_modal.ai_logic = synthesizeAiLogicBridge(node.tri_modal.human_text, code, node.human_layer?.summary);
  node.ai_explanation = node.tri_modal.ai_logic;
  node.cognitive.ai_understanding = node.tri_modal.ai_logic;
  node.tri_modal.lean_status = code.trim() ? 'draft' : 'na';
  node.tri_modal.last_sync_dir = 'lean_to_ai';
  computeLiveUrgency(node);
  touchNodeSyncMeta(node, 'human_node_inspector');
  syncState();
  renderAll();
}

async function verifyLeanNodeCode(nodeId, opts = {}) {
  const node = state.nodes.find(n => n.id === nodeId);
  if (!node) return;
  ensureV32NodeFields(node);
  if (node.lean_locked) {
    renderRoomsWikiCard();
    return;
  }
  let code = (node.tri_modal?.lean_code || node.lean_code || '').trim();
  if (!code && isConsoleBridgeEnabled() && state.console_state && state.console_state.rooms && state.console_state.rooms[node.id]) {
    code = window.ExocortexEngine.draftLeanProofStubFromRoom(state.console_state.rooms[node.id]);
    node.tri_modal.lean_code = code;
    node.lean_code = code;
  }
  if (!code) { node.tri_modal.lean_status = 'na'; syncState(); renderAll(); return; }

  let realReceipt = null;
  const hostedOnFb = typeof isHostedOnFirebase === 'function' && isHostedOnFirebase();
  if (!hostedOnFb) {
    try {
      const res = await consoleServerFetch('/api/lean/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lean_code: code,
          room_id: node.id,
          collapse_on_pass: Boolean(opts.collapseOnPass),
          apiKey: getEffectiveGeminiKey()
        })
      });
      const data = await res.json().catch(() => null);
      if (data && data.verification) realReceipt = data.verification;
      if (data && data.state && isConsoleBridgeEnabled()) {
        saveLocalConsoleStateBridge(data.state);
      }
    } catch (_) {}
  }

  const steMeaning = (isConsoleBridgeEnabled() && typeof window.ExocortexEngine.translateLeanToSteDeterministic === 'function')
    ? window.ExocortexEngine.translateLeanToSteDeterministic(code)
    : null;

  if (realReceipt && realReceipt.ok === true && realReceipt.backend === 'lean4' && Number(realReceipt.exit_code) === 0) {
    const res = verifyNodeLeanAndAiLogic(node, { realLeanReceipt: realReceipt });
    node.lean_check = Object.assign({}, res.lean_check, {
      status: 'VERIFIED',
      backend: realReceipt.backend,
      lean_version: realReceipt.lean_version || '',
      duration_ms: realReceipt.duration_ms || 0,
      ste_back_translation: steMeaning
    });
    if (res.status === 'verified') node.resolved = true;
  } else if (realReceipt && realReceipt.ok === false) {
    node.tri_modal.lean_status = 'lean_logic_fail';
    node.lean_check = {
      status: realReceipt.code === 'ERR_LEAN_RUNNER_UNAVAILABLE' ? 'UNCHECKED' : 'FAILED',
      backend: realReceipt.backend || 'none',
      errors: realReceipt.diagnostics && realReceipt.diagnostics.length ? realReceipt.diagnostics : [realReceipt.error || 'Lean 4 verification failed'],
      ste_back_translation: steMeaning,
      symbols: []
    };
  } else {
    verifyNodeLeanAndAiLogic(node, {});
    if (node.lean_check && steMeaning) node.lean_check.ste_back_translation = steMeaning;
  }

  computeLiveUrgency(node);
  touchNodeSyncMeta(node, 'human_node_inspector');
  if (isConsoleBridgeEnabled() && state.console_state) {
    projectConsoleStateToVisualNodes(state.console_state);
  }
  await syncState();
  renderAll();
}

function openProjectCompilerModal() {
  const projNodes = getProjectNodes();
  const compiled = runScopedTopologicalCompiler(projNodes);
  const filteredNodes = projNodes.filter(n =>
    (state.compiler_include_raw_anchors || !isRawAnchorForCompiler(n)) &&
    (state.compiler_include_quarantined || n.gc_status !== 'quarantined')
  );
  const sortedNodes = sortNodesUrgencyLeafFirst(filteredNodes);
  const rulesReadyCount = sortedNodes.filter(n => (n.human_notes || n.human_layer?.raw_notes || '').trim()).length;
  const combinedCode = compiled.code;

  // Generate Full AI System Explanation (room-by-room walkthrough)
  const aiExplanation = sortedNodes
    .map(n => {
      const deps = (n.ai_layer && n.ai_layer.edges) || [];
      const depNames = deps.map(eid => {
        const dep = projNodes.find(x => x.id === eid);
        return dep ? `${humanizeSymbolName(dep.human_layer?.summary)} (${dep.ai_layer?.room_cluster})` : null;
      }).filter(Boolean);
      return `📦 ${humanizeSymbolName(n.human_layer?.summary)} (${n.ai_layer?.room_cluster || 'General'}): ${cleanCompilerText(n.tri_modal?.ai_logic || n.ai_explanation || n.human_layer?.raw_notes, 300) || 'No explanation'}\n  -> Connects to: ${depNames.join(', ') || 'Standalone'}`;
    })
    .join('\n\n');

  // Generate Combined Human Spec Output (all human decisions, questions, priority weights)
  const humanSpec = sortedNodes
    .map(n => {
      const focus = typeof computeLiveUrgency === 'function' ? computeLiveUrgency(n).score : 5;
      return `Node: ${humanizeSymbolName(n.human_layer?.summary)}\n  Question: ${n.question || 'None'}\n  System Urgency: ${focus}/10\n  Lean Status: ${n.tri_modal?.lean_status || 'na'}\n  Approved Rules & Notes: ${n.human_notes || n.human_layer?.raw_notes || 'None'}\n  ----\n`;
    })
    .join('');

  const nameEl = document.getElementById('compiler_project_name');
  const codeEl = document.getElementById('compiler_code_out');
  const aiEl = document.getElementById('compiler_ai_out');
  const humanEl = document.getElementById('compiler_human_out');
  const statusEl = document.getElementById('compiler_test_status');
  const modalEl = document.getElementById('project_compiler_modal');

  if (nameEl) nameEl.textContent = state.active_project_id || 'Auto_Pitcher';
  if (codeEl) codeEl.value = combinedCode || '// No cards in this project yet. Add ideas or scan files first.';
  if (aiEl) aiEl.textContent = aiExplanation || 'No AI explanations available.';
  if (humanEl) humanEl.textContent = humanSpec || 'No human spec data available.';
  if (statusEl) {
    const gcNote = compiled.quarantinedCount ? ` · 🧹 ${compiled.quarantinedCount} GC quarantined excluded` : '';
    statusEl.innerHTML = compiled.halted
      ? `<span style="color:var(--danger);font-weight:700;">🛑 Compiler Halted (Urgency = 3): Merge/Cycle conflict detected.</span>`
      : `${sortedNodes.length} card(s) loaded (${rulesReadyCount} with notes · ${compiled.allApproved ? '✅ Clean Export' : `⚠️ [UNAPPROVED / DRAFT]: ${compiled.unapprovedCount} open`}${gcNote}). <button type="button" onclick="compileApprovedRulesIntoCode()" style="margin-left:6px;padding:2px 8px;font-size:0.68rem;background:#7C3AED;color:#fff;border:none;border-radius:4px;cursor:pointer;font-weight:700;">⚡ Compile Approved Rules into Code</button>`;
  }
  if (modalEl) modalEl.style.display = 'flex';
}

function runScopedTopologicalCompiler(projNodes = getProjectNodes()) {
  const rawList = Array.isArray(projNodes) ? projNodes : [];
  const quarantinedNodes = rawList.filter(n => n && n.gc_status === 'quarantined');
  const filtered = rawList.filter(n =>
    (state.compiler_include_raw_anchors || !isRawAnchorForCompiler(n)) &&
    (state.compiler_include_quarantined || n.gc_status !== 'quarantined')
  );
  const { metrics, inCycleSet } = computeGraphCyclesAndMetrics(filtered);
  const conflicts = filtered.filter(n => n.verify_emotion?.status === 'DEVICE_CONFLICT' || n.ai_layer?.status === 'spec_conflict' || inCycleSet.has(n.id));
  if (conflicts.length > 0) {
    conflicts.forEach(c => {
      ensureV32NodeFields(c);
      c.ai_layer.foreground_urgency = 3; c.verify_emotion.urgency = 3; c.urgency = Math.max(8, c.urgency || 8);
    });
    const conflictNames = conflicts.map(c => humanizeSymbolName(c.human_layer?.summary || c.id)).join(', ');
    return {
      halted: true, urgency: 3, conflictNodes: conflicts.map(c => c.id), quarantinedCount: quarantinedNodes.length,
      code: `// 🛑 SCOPED TOPOLOGICAL COMPILER HALTED [Urgency = 3]\n// Merge / Cycle conflict detected in: ${conflictNames}\n// Resolve conflicts before clean compilation.`,
      notesAppendix: ''
    };
  }

  const byId = new Map(filtered.map(n => [n.id, n]));
  const inDeg = new Map(filtered.map(n => [n.id, 0]));
  filtered.forEach(n => { (n.ai_layer?.edges || []).forEach(eid => { if (byId.has(eid) && eid !== n.id) inDeg.set(eid, (inDeg.get(eid) || 0) + 1); }); });
  // Deterministic tie-breaking by node ID so repeated builds produce identical order
  const q = filtered.filter(n => (inDeg.get(n.id) || 0) === 0).sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const topoOrder = [], seen = new Set();
  while (q.length) {
    const cur = q.shift();
    if (seen.has(cur.id)) continue;
    seen.add(cur.id); topoOrder.push(cur);
    const nextReady = [];
    (cur.ai_layer?.edges || []).forEach(eid => {
      if (!byId.has(eid)) return;
      inDeg.set(eid, Math.max(0, (inDeg.get(eid) || 0) - 1));
      if (inDeg.get(eid) === 0) nextReady.push(byId.get(eid));
    });
    nextReady.sort((a, b) => String(a.id).localeCompare(String(b.id))).forEach(n => q.push(n));
  }
  filtered.filter(n => !seen.has(n.id)).sort((a, b) => String(a.id).localeCompare(String(b.id))).forEach(n => topoOrder.push(n));

  const deadEnds = [], topSections = [], bodySections = [], bottomSections = [], unapprovedNodes = [];
  const formatSection = (n, idxLabel) => {
    const title = humanizeSymbolName(n.human_layer?.summary || n.id);
    const ptrTag = n.docMemoryRef?.pointerLabel || n.ai_layer?.source_pointer || n.id;
    const rawAiLogic = n.tri_modal?.ai_logic || n.ai_explanation || '';
    const aiLogic = (typeof isSteTargetAllowed === 'function' && isSteTargetAllowed(n, 'derived') && typeof formatSte100Text === 'function')
      ? formatSte100Text(rawAiLogic)
      : rawAiLogic;
    const leanCode = n.tri_modal?.lean_code || '';
    const leanSt = n.tri_modal?.lean_status || 'na';
    const inherited = typeof resolveInheritedConstraintsForNode === 'function' ? resolveInheritedConstraintsForNode(n, filtered) : [];
    const constraintComment = inherited.length
      ? `// @constraints [span_3d/override]: ${inherited.map(c => `${c.title} (${c.via})`).join(' | ')}\n`
      : '';
    const isApproved = Boolean(n.resolved || n.verify_emotion?.status === 'PASS' || /✅\s*Approved/i.test(n.human_notes || ''));
    const stamp = isApproved ? '' : '// [UNAPPROVED / DRAFT]\n';
    const existingCode = (n.ai_layer?.code_snippet || '').trim();
    const body = existingCode || `// Spec (${n.output_target || 'formal_spec'}): ${aiLogic || 'Pending'}\n${leanCode ? `/* Lean (${leanSt}):\n${leanCode}\n*/` : '// No code output generated (explicit build/request only)'}`;
    return { title, ptrTag, isApproved, body, text: `${stamp}${constraintComment}// === STAGE ${idxLabel} [${(n.placement_anchors || ['body']).join('+')}]: ${title} [${ptrTag}] ===\n${body}` };
  };

  topoOrder.forEach((n, idx) => {
    ensureV32NodeFields(n);
    const isApproved = Boolean(n.resolved || n.verify_emotion?.status === 'PASS' || /✅\s*Approved/i.test(n.human_notes || ''));
    if (!isApproved) unapprovedNodes.push(n);
    const anchors = Array.isArray(n.placement_anchors) && n.placement_anchors.length ? n.placement_anchors : ['body'];
    const isDeadEnd = !anchors.includes('top') && !anchors.includes('bottom') && (n.ai_layer?.edges || []).length === 0 && (metrics.get(n.id)?.downstreamFanOut || 0) === 0 && topoOrder.length > 1;
    if (isDeadEnd) {
      const title = humanizeSymbolName(n.human_layer?.summary || n.id);
      const ptrTag = n.docMemoryRef?.pointerLabel || n.ai_layer?.source_pointer || n.id;
      const aiLogic = n.tri_modal?.ai_logic || n.ai_explanation || '';
      deadEnds.push(`// @note [${ptrTag}] ${title}: ${aiLogic || 'Dead-end leaf note'}`);
      return;
    }
    const sec = formatSection(n, idx + 1);
    if (anchors.includes('top')) {
      topSections.push(sec.text);
      if (anchors.includes('bottom')) {
        const mirroredLines = sec.body.split('\n').slice(0, 12).map(l => `// ${l}`).join('\n');
        bottomSections.push(`// === @mirror [top+bottom anchor] ${sec.title} [${sec.ptrTag}] (single source-of-truth: ${n.id}) ===\n${mirroredLines}`);
      }
    } else if (anchors.includes('bottom')) {
      bottomSections.push(sec.text);
    } else {
      bodySections.push(sec.text);
    }
  });

  const allApproved = unapprovedNodes.length === 0 && (state.staging_nodes || []).length === 0 && (state.pending_p_bridges || []).filter(b => b.status === 'pending').length === 0;
  const gcHeader = quarantinedNodes.length && !state.compiler_include_quarantined
    ? `// 🧹 GARBAGE COLLECTOR: Excluded ${quarantinedNodes.length} quarantined low-value/redundant node(s) by default.\n`
    : '';
  const headerGate = (allApproved
    ? '// ✅ EXPORT GATE: FULL APPROVAL VERIFIED (Clean Build)\n'
    : `// ⚠️ [UNAPPROVED / DRAFT] PARTIAL EXPORT — ${unapprovedNodes.length} open node(s), ${(state.staging_nodes || []).length} staged\n`) + gcHeader;
  const appendix = deadEnds.length ? `\n\n// === @note APPENDICES (Dead-End Nodes) ===\n${deadEnds.join('\n')}` : '';
  const allSections = [...topSections, ...bodySections, ...bottomSections];
  return { halted: false, allApproved, unapprovedCount: unapprovedNodes.length, quarantinedCount: quarantinedNodes.length, code: headerGate + allSections.join('\n\n') + appendix, notesAppendix: appendix };
}

function classifySandboxError(errMsg) {
  const msg = String(errMsg || '');
  if (/ENV_MISSING|MISSING_KEY|PORT_REFUSED|ENOENT|ECONNREFUSED|EACCES|Failed to fetch/i.test(msg)) return 'ENV_BLOCKER';
  if (/EGRESS_BLOCKED/i.test(msg)) return 'EGRESS_BLOCKED';
  return 'LOGIC_OR_SYNTAX';
}

function PreRetryClassifier(errMsg) {
  const kind = classifySandboxError(errMsg);
  if (kind === 'ENV_BLOCKER' || kind === 'EGRESS_BLOCKED') {
    return {
      category: kind,
      allowRetry: false,
      maxFlashRetries: 0,
      maxStrongEscalations: 0,
      checklist: [
        'Check that local server.js is running and reachable.',
        'Verify your Gemini key or environment variable is set.',
        'Confirm zero-egress sandbox rules are respected.'
      ]
    };
  }
  return {
    category: 'LOGIC_BUG',
    allowRetry: true,
    maxFlashRetries: 2,
    maxStrongEscalations: 1,
    checklist: []
  };
}

function testCombinedBuildOffline() {
  const code = document.getElementById('compiler_code_out').value || '';
  const validateScript = new Function('return ' + code);
  try {
    validateScript();
    document.getElementById('compiler_test_status').textContent = '✅ Syntax valid - offline build test passed';
    document.getElementById('compiler_test_status').style.color = 'var(--success)';
  } catch (e) {
    document.getElementById('compiler_test_status').textContent = `❌ Syntax error: ${e.message}`;
    document.getElementById('compiler_test_status').style.color = 'var(--danger)';
  }
}

async function runServerCodeTest() {
  const code = document.getElementById('compiler_code_out')?.value || '';
  const statusEl = document.getElementById('compiler_test_status');
  if (!statusEl) return;
  statusEl.textContent = '⏳ Running Node syntax & execution test...';
  statusEl.style.color = 'var(--text-muted)';
  try {
    const res = await fetch(`${getServerBaseUrl()}/api/run-test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code })
    });
    const data = await res.json();
    if (data.ok) {
      const out = (data.stdout || '').trim();
      statusEl.textContent = `✅ Test passed${out ? ' | Output: ' + out.slice(0, 200) : ''}`;
      statusEl.style.color = 'var(--success)';
    } else {
      statusEl.textContent = `❌ Test failed: ${(data.stderr || data.error || 'Unknown error').slice(0, 240)}`;
      statusEl.style.color = 'var(--danger)';
    }
  } catch (e) {
    statusEl.textContent = `❌ Server test unreachable: ${e.message}`;
    statusEl.style.color = 'var(--danger)';
  }
}

function downloadCombinedBuild() {
  const code = document.getElementById('compiler_code_out').value || '// No code';
  const blob = new Blob([code], { type: 'application/javascript' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'exocortex_bundle.js';
  a.click();
  URL.revokeObjectURL(url);
}

function closeProjectCompilerModal() {
  const modal = document.getElementById('project_compiler_modal');
  if (modal) modal.style.display = 'none';
}

function runZeroEgressWebWorker(code, lockedAssertions) {
  return new Promise((resolve) => {
    const workerSrc = `
      const blockEgress = (name) => () => { throw new Error('EGRESS_BLOCKED: ' + name + ' disabled in ZERO_EGRESS_SANDBOX'); };
      self.fetch = blockEgress('fetch');
      self.XMLHttpRequest = blockEgress('XMLHttpRequest');
      self.WebSocket = blockEgress('WebSocket');
      self.EventSource = blockEgress('EventSource');
      self.UrlFetchApp = { fetch: blockEgress('UrlFetchApp.fetch') };
      if (self.navigator) { try { self.navigator.sendBeacon = blockEgress('sendBeacon'); } catch (e) {} }
      self.onmessage = function(ev) {
        const logs = [];
        const results = [];
        const console = { log: (...a) => logs.push(a.join(' ')), warn: (...a) => logs.push('[WARN] ' + a.join(' ')), error: (...a) => logs.push('[ERR] ' + a.join(' ')) };
        const Logger = { log: (...a) => logs.push(a.join(' ')) };
        const assert = (cond, msg) => { if (!cond) throw new Error('ASSERTION_FAIL: ' + (msg || 'false')); results.push('PASS: ' + (msg || 'ok')); };
        try {
          const fn = new Function('console', 'Logger', 'UrlFetchApp', 'assert', 'LOCKED_ASSERTIONS', '"use strict";\\n' + ev.data.code + '\\n' + (ev.data.assertions || []).filter(a => /^assert\\s*\\(/i.test(a)).join('\\n'));
          const out = fn(console, Logger, self.UrlFetchApp, assert, ev.data.assertions || []);
          self.postMessage({ ok: true, sandbox_type: 'web_worker', proof_output: ['✅ WebWorker ZERO_EGRESS PASS', ...results, ...logs, out !== undefined ? 'Result: ' + String(out) : ''].filter(Boolean).join('\\n') });
        } catch (err) {
          self.postMessage({ ok: false, sandbox_type: 'web_worker', error: err.message, proof_output: ['❌ ' + err.message, ...logs].join('\\n') });
        }
      };
    `;
    const blob = new Blob([workerSrc], { type: 'application/javascript' });
    const url = URL.createObjectURL(blob);
    const worker = new Worker(url);
    const timer = setTimeout(() => {
      worker.terminate(); URL.revokeObjectURL(url);
      resolve({ ok: false, sandbox_type: 'web_worker', error: 'TIMEOUT', proof_output: '❌ TIMEOUT (1500ms)' });
    }, 1500);
    worker.onmessage = (e) => { clearTimeout(timer); worker.terminate(); URL.revokeObjectURL(url); resolve(e.data); };
    worker.onerror = (err) => { clearTimeout(timer); worker.terminate(); URL.revokeObjectURL(url); resolve({ ok: false, sandbox_type: 'web_worker', error: err.message, proof_output: '❌ ' + err.message }); };
    worker.postMessage({ code: String(code || ''), assertions: lockedAssertions || [] });
  });
}

function stage_patch_card(node, proposedCode, proofSummary, modelUsed) {
  ensureV32NodeFields(node);
  const patchId = 'patch-' + Math.random().toString(36).substring(2, 9);
  state.staged_patches = (state.staged_patches || []).filter(p => p.node_id !== node.id);
  state.staged_patches.push({
    patch_id: patchId,
    node_id: node.id,
    node_title: humanizeSymbolName(node.human_layer.summary),
    proposed_code: proposedCode,
    proof_summary: proofSummary,
    model_used: modelUsed
  });
  renderStagingBar();
}

function commitStagedPatch(patchId) {
  const idx = (state.staged_patches || []).findIndex(p => p.patch_id === patchId);
  if (idx === -1) return;
  const patch = state.staged_patches.splice(idx, 1)[0];
  const node = state.nodes.find(n => n.id === patch.node_id);
  if (!node) return;
  ensureV32NodeFields(node);
  node.ai_layer.code_snippet = patch.proposed_code;
  node.verify_emotion.status = 'PASS';
  node.verify_emotion.urgency = 1;
  node.ai_layer.foreground_urgency = 1;
  node.verify_emotion.proof_output = patch.proof_summary;
  node.verify_emotion.receipts_ledger.push({
    ts: new Date().toISOString(), actor: 'human', trigger: 'HUMAN_COMMIT_GATE', diff: `Committed patch (${patch.model_used})`, blast_radius: [node.id, ...(node.topology.outputs_to || [])]
  });
  touchNodeSyncMeta(node, 'ai_bottom_up_patch');
  syncState();
  renderAll();
}

function discardStagedPatch(patchId) {
  state.staged_patches = (state.staged_patches || []).filter(p => p.patch_id !== patchId);
  renderStagingBar();
}

async function runZeroEgressSandboxForNode(nodeId) {
  const node = state.nodes.find(n => n.id === nodeId);
  if (!node) return { ok: false };
  ensureV32NodeFields(node);
  const code = (node.ai_layer && node.ai_layer.code_snippet) || '';
  const assertions = node.verify_emotion.locked_assertions || [];

  if (!code.trim()) {
    const hasNotes = Boolean((node.human_notes || node.human_layer?.raw_notes || '').trim());
    const hasQuestion = Boolean((node.question || '').trim());
    const checklist = [
      hasNotes ? '✅ Human intent / notes present' : '⚠️ Add human notes or a code snippet first',
      hasQuestion ? '✅ Open design question tracked' : '✅ No blocking questions',
      assertions.length ? `✅ ${assertions.length} locked assertion(s) ready` : 'ℹ️ Plain-English logic check (no code snippet attached)'
    ].join(' | ');
    node.verify_emotion.status = hasNotes ? 'PASS' : 'PENDING';
    node.verify_emotion.last_run = Date.now();
    node.verify_emotion.summary = checklist;
    syncState();
    renderAll();
    return { ok: hasNotes, summary: checklist };
  }

  const execOnce = async (candidateCode) => {
    if (window.location.protocol === 'file:') {
      return await runZeroEgressWebWorker(candidateCode, assertions);
    }
    try {
      const baseUrl = getServerBaseUrl(node.project_id);
      const r = await fetch(`${baseUrl}/sandbox-exec`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: candidateCode, locked_assertions: assertions })
      });
      if (!r.ok) throw new Error(`PORT_REFUSED: HTTP ${r.status}`);
      return await r.json();
    } catch (err) {
      if (/Failed to fetch|PORT_REFUSED|ECONNREFUSED/i.test(err.message)) {
        return { ok: false, error_kind: 'ENV_BLOCKER', error: `ENV_MISSING / PORT_REFUSED: ${err.message}` };
      }
      return await runZeroEgressWebWorker(candidateCode, assertions);
    }
  };

  let res = await execOnce(code);
  if (res.ok) {
    node.verify_emotion.status = 'PASS';
    node.verify_emotion.urgency = 1;
    node.verify_emotion.retry_count = 0;
    node.verify_emotion.proof_output = res.proof_output;
    node.verify_emotion.receipts_ledger.push({ ts: new Date().toISOString(), actor: 'sandbox', trigger: res.sandbox_type, diff: 'PASS', blast_radius: [node.id] });
    touchNodeSyncMeta(node, 'ai_bottom_up_patch');
    syncState();
    renderAll();
    return res;
  }

  const cls = classifySandboxError(res.error_kind || res.error);
  if (cls === 'ENV_BLOCKER' || cls === 'EGRESS_BLOCKED') {
    node.verify_emotion.status = 'ENV_BLOCKER';
    node.verify_emotion.urgency = 3;
    node.ai_layer.foreground_urgency = 3;
    node.verify_emotion.retry_count = 0;
    node.verify_emotion.proof_output = `🚧 ${cls} (0 retries — halted):\n${res.error}\nChecklist:\n- Check env_lock: ${(node.env_lock || []).join(', ')}\n- Start local server (:3000 host / :3001 target_penny) or mock network via locked_assertions[]`;
    syncState();
    renderAll();
    return res;
  }

  const apiKey = getEffectiveGeminiKey();
  for (let retry = 1; retry <= 3 && apiKey; retry++) {
    node.verify_emotion.retry_count = retry;
    const tier = retry <= 2 ? 'fast' : 'strong';
    const modelLabel = tier === 'strong' ? state.model_strong : state.model_fast;
    try {
      const prompt = `Fix this isolated Leaf-0 JS function so it passes locked_assertions[] under ZERO_EGRESS_SANDBOX (no fetch/require/net).
Locked Assertions (READ-ONLY): ${JSON.stringify(assertions)}
Error: ${res.error}
Code:\n${code.slice(0, 2200)}
Return ONLY valid JSON: {"patched_code":"..."}`;
      const resp = await fetch(getGeminiEndpoint(tier), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-goog-api-key': apiKey },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.15, responseMimeType: 'application/json' } })
      });
      if (!resp.ok) continue;
      const data = await resp.json();
      const parsed = JSON.parse(data.candidates?.[0]?.content?.parts?.[0]?.text || '{}');
      if (!parsed.patched_code) continue;
      const check = await execOnce(parsed.patched_code);
      if (check.ok) {
        node.verify_emotion.status = 'NEEDS_HUMAN';
        node.verify_emotion.proof_output = `🛡️ Patch verified in sandbox via ${modelLabel} (awaiting Human Commit Gate):\n${check.proof_output}`;
        stage_patch_card(node, parsed.patched_code, check.proof_output, modelLabel);
        syncState();
        renderAll();
        return check;
      }
      res = check;
    } catch (e) { console.warn('[Retry]', retry, e.message); }
  }

  node.verify_emotion.status = 'FAIL';
  node.verify_emotion.urgency = 3;
  node.ai_layer.foreground_urgency = 3;
  node.verify_emotion.proof_output = `🛑 Hard Stop after ${node.verify_emotion.retry_count} retries:\n${res.proof_output || res.error}`;
  syncState();
  renderAll();
  return res;
}

async function runBottomUpLeafZeroVerification() {
  const projNodes = getProjectNodes().filter(n => n.ai_layer && n.ai_layer.code_snippet);
  if (!projNodes.length) return alert('No code_unit nodes with code snippets in this project.');
  const ordered = dagSortLeafZero(projNodes);
  const leafZero = ordered.filter(n => (n.topology?.outputs_to?.length || 0) === 0);
  const targets = leafZero.length ? leafZero : ordered.slice(0, 3);
  for (const n of targets) {
    const r = await runZeroEgressSandboxForNode(n.id);
    if (!r.ok && n.verify_emotion.status === 'ENV_BLOCKER') break;
  }
}


// ============================================================================
// PHASE 36 — V3.6 WIREFRAME: LEFT SIDEBAR RAIL · CENTER ROOM BUBBLE · CAPTURE
// ============================================================================
function toggleSidebarTreeOrder() {
  state.sidebar_tree_order = state.sidebar_tree_order === 'urgency' ? 'logical' : 'urgency';
  renderV36Wireframe();
}

function toggleSidebarArchivedBucket() {
  state.sidebar_show_archived = !state.sidebar_show_archived;
  renderV36Wireframe();
}

function toggleRoomFlowCluster(clusterKey) {
  if (!state.collapsed_room_clusters || typeof state.collapsed_room_clusters !== 'object') {
    state.collapsed_room_clusters = {};
  }
  const key = String(clusterKey || 'default');
  state.collapsed_room_clusters[key] = !state.collapsed_room_clusters[key];
  renderV36Wireframe();
}

function toggleV36BottomPanel(which) {
  if (which === 'lean') state.hide_lean_panel = !state.hide_lean_panel;
  if (which === 'yaml') state.hide_yaml_panel = !state.hide_yaml_panel;
  renderV36Wireframe();
}

function toggleCaptureChatBox(forceState = null) {
  state.capture_chat_collapsed = typeof forceState === 'boolean' ? forceState : !state.capture_chat_collapsed;
  renderV36BottomRightCapture();
}

function previewBoundaryPointer(targetRoomId, sharedNodeId = null) {
  state.hovered_boundary_pointer = targetRoomId ? { room_id: targetRoomId, node_id: sharedNodeId || null } : null;
  const rooms = (state.goal_rooms || []).filter(r => !r.project_id || r.project_id === state.active_project_id);
  const activeRoom = typeof getActiveFocusRoom === 'function' ? getActiveFocusRoom() : rooms[0] || null;
  const projNodes = typeof getProjectNodes === 'function' ? getProjectNodes() : [];
  renderV36CenterRoomBubble(activeRoom, projNodes, rooms);
}

function clearBoundaryPointerPreview() {
  if (!state.hovered_boundary_pointer) return;
  state.hovered_boundary_pointer = null;
  const rooms = (state.goal_rooms || []).filter(r => !r.project_id || r.project_id === state.active_project_id);
  const activeRoom = typeof getActiveFocusRoom === 'function' ? getActiveFocusRoom() : rooms[0] || null;
  const projNodes = typeof getProjectNodes === 'function' ? getProjectNodes() : [];
  renderV36CenterRoomBubble(activeRoom, projNodes, rooms);
}

function classifyNodeFlowRole(node, activeRoom = null) {
  if (!node) return 'Idea';
  if (activeRoom && Array.isArray(node.room_memberships)) {
    const m = node.room_memberships.find(rm => rm && rm.room_id === activeRoom.room_id);
    if (m && ['Idea', 'In', 'Function', 'Out'].includes(m.role_in_room)) return m.role_in_room;
  }
  const nt = String(node.node_type || node.type || 'idea').toLowerCase();
  if (['function', 'code_unit'].includes(nt)) return 'Function';
  if (['sheet_table', 'tracker_ref', 'merged_spec'].includes(nt)) return 'Out';
  if ((node.connectors?.used_by?.length || 0) === 0 && (node.connectors?.uses?.length || 0) > 0) return 'In';
  if ((node.connectors?.uses?.length || 0) === 0 && (node.connectors?.used_by?.length || 0) > 0) return 'Out';
  return 'Idea';
}

function getV36NodeOrderScore(node) {
  if (!node) return 0;
  const leanSt = node.lean_check?.status || 'UNCHECKED';
  if (leanSt === 'FAILED' || node.has_contradiction) return 3;
  if (node.lean_locked || node.sub_state === 'CO_THINKING_PAUSE') return 2;
  return 1;
}

function sortNodesLogicalOrder(nodes, activeRoom = null) {
  const list = Array.isArray(nodes) ? [...nodes] : [];
  const rankMap = new Map();
  if (activeRoom && Array.isArray(activeRoom.in_room_logical_links)) {
    activeRoom.in_room_logical_links.forEach((lnk, idx) => {
      if (lnk && lnk.from_id && !rankMap.has(lnk.from_id)) rankMap.set(lnk.from_id, idx * 2);
      if (lnk && lnk.to_id) rankMap.set(lnk.to_id, Math.max(rankMap.get(lnk.to_id) ?? 0, idx * 2 + 1));
    });
  }
  return list.sort((a, b) => {
    const ra = rankMap.has(a.id) ? rankMap.get(a.id) : Number.MAX_SAFE_INTEGER;
    const rb = rankMap.has(b.id) ? rankMap.get(b.id) : Number.MAX_SAFE_INTEGER;
    if (ra !== rb) return ra - rb;
    const az = Number(a.human_layer?.spatial_pos?.z ?? 0);
    const bz = Number(b.human_layer?.spatial_pos?.z ?? 0);
    if (az !== bz) return az - bz;
    const ax = Number(a.human_layer?.spatial_pos?.x ?? 0);
    const bx = Number(b.human_layer?.spatial_pos?.x ?? 0);
    return ax - bx;
  });
}

function sanitizeRoomDisplayText(text, jargonLevel = null) {
  const level = jargonLevel || (typeof getJargonLevel === 'function' ? getJargonLevel() : 'plain_english');
  const raw = String(text || '');
  if (!raw) return '';
  let lines = raw
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => l && !/^[=\-_]{3,}$/.test(l));
  if (level !== 'tech_talk') {
    lines = lines.map(l =>
      l
        .replace(/^(?:Rank|Title|Due|Next Step|Next Action|Status|Priority|Owner)\s*:\s*/i, '')
        .replace(/\[[^\]]*?z:\s*-?\d+\]\s*·\s*Lean:\w+/gi, '')
        .replace(/\|?\s*Formal symbols:\s*\[[^\]]*\]/gi, '')
        .replace(/\[[A-Za-z0-9_.\s-]+\]\s*(?:\|\s*Intent:\s*)?/gi, '')
        .replace(/\|?\s*Intent:\s*/gi, '')
        .replace(/[=\-_]{3,}/g, ' ')
        .trim()
    ).filter(Boolean);
  } else {
    lines = lines.map(l => l.replace(/[=\-_]{4,}/g, ' ').trim()).filter(Boolean);
  }
  return lines.join(' · ').replace(/\s{2,}/g, ' ').trim();
}

function sanitizeChatDisplayText(text, jargonLevel = null) {
  const level = jargonLevel || (typeof getJargonLevel === 'function' ? getJargonLevel() : 'plain_english');
  const raw = String(text || '').replace(/\r\n/g, '\n');
  if (!raw.trim()) return '';
  let lines = raw
    .split('\n')
    .filter(l => !/^[=\-_]{3,}$/.test(l.trim()));
  if (level !== 'tech_talk') {
    lines = lines.map(l =>
      l
        .replace(/\[[^\]]*?z:\s*-?\d+\]\s*·\s*Lean:\w+/gi, '')
        .replace(/\|?\s*Formal symbols:\s*\[[^\]]*\]/gi, '')
        .replace(/\[[A-Za-z0-9_.\s-]+\]\s*(?:\|\s*Intent:\s*)?/gi, '')
        .replace(/\|?\s*Intent:\s*/gi, '')
        .replace(/\s*\(\s*`?(?:id:\s*)?(?:room|node|n|staged|chat-node|fn)-[a-z0-9_-]+`?\s*\)/gi, '')
        .replace(/[=\-_]{4,}/g, ' ')
        .replace(/[ \t]{2,}/g, ' ')
        .trim()
    );
  } else {
    lines = lines.map(l => l.replace(/[=\-_]{4,}/g, ' ').replace(/[ \t]{2,}/g, ' ').trim());
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function renderFormattedChatHtml(text, jargonLevel = null) {
  const preCleaned = typeof sanitizeAiChatText === 'function' ? sanitizeAiChatText(text || '') : String(text || '');
  const clean = sanitizeChatDisplayText(preCleaned, jargonLevel);
  if (!clean) return '<p></p>';
  const formatInline = (s) => escapeHtml(String(s || ''))
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`\n]+)`/g, '<code>$1</code>');

  const blocks = [];
  let paraLines = [];
  let listType = null;
  let listItems = [];

  const flushPara = () => {
    if (!paraLines.length) return;
    blocks.push(`<p>${paraLines.map(formatInline).join('<br>')}</p>`);
    paraLines = [];
  };
  const flushList = () => {
    if (!listItems.length) return;
    blocks.push(`<${listType} class="gemini-chat-list">${listItems.map(li => `<li>${formatInline(li)}</li>`).join('')}</${listType}>`);
    listType = null;
    listItems = [];
  };

  clean.split('\n').forEach(line => {
    const t = line.trim();
    if (!t) {
      flushPara();
      flushList();
      return;
    }
    const olMatch = t.match(/^\d+\.\s+(.+)$/);
    if (olMatch) {
      flushPara();
      if (listType && listType !== 'ol') flushList();
      listType = 'ol';
      listItems.push(olMatch[1]);
      return;
    }
    const ulMatch = t.match(/^(?:[-*•])\s+(.+)$/);
    if (ulMatch) {
      flushPara();
      if (listType && listType !== 'ul') flushList();
      listType = 'ul';
      listItems.push(ulMatch[1]);
      return;
    }
    if (t.startsWith('❓')) {
      flushPara();
      flushList();
      blocks.push(`<div class="gemini-chat-question">${formatInline(t)}</div>`);
      return;
    }
    if (t.startsWith('🔎') || t.startsWith('✅')) {
      flushPara();
      flushList();
      blocks.push(`<div class="gemini-chat-receipt">${formatInline(t)}</div>`);
      return;
    }
    flushList();
    paraLines.push(t);
  });
  flushPara();
  flushList();
  return blocks.join('') || '<p></p>';
}

const JS_RESERVED_WORDS = new Set([
  'break','case','catch','class','const','continue','debugger','default','delete','do','else',
  'export','extends','false','finally','for','function','if','import','in','instanceof','let',
  'new','null','return','super','switch','this','throw','true','try','typeof','var','void',
  'while','with','yield','enum','implements','interface','package','private','protected','public',
  'static','await','async','eval','arguments'
]);

function toSafeJsIdentifier(rawTitle, rawNotes = '', roomTitle = '') {
  const stripRole = s => String(s || '')
    .replace(/^(?:Function|Goal|Sub-?goal|Objective|Input|Output|Rule|Task|Step|Note|Idea|Fix)\s*[:\-–—]+\s*/i, '')
    .trim();
  const cleanTitle = stripRole(rawTitle);
  const cleanNotes = stripRole(rawNotes);
  let words = cleanTitle.replace(/[^a-zA-Z0-9]+/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (words.length < 2 && cleanNotes) {
    const noteWords = cleanNotes.replace(/[^a-zA-Z0-9]+/g, ' ').trim().split(/\s+/).filter(Boolean);
    words = words.length ? [...words, ...noteWords.slice(0, 3)] : noteWords.slice(0, 4);
  }
  if (!words.length && roomTitle) {
    words = ['run', ...String(roomTitle).replace(/[^a-zA-Z0-9]+/g, ' ').trim().split(/\s+/).filter(Boolean), 'Step'];
  }
  let ident = words
    .slice(0, 4)
    .map((w, i) => {
      if (i === 0) return w.charAt(0).toLowerCase() + w.slice(1);
      return w.charAt(0).toUpperCase() + w.slice(1);
    })
    .join('')
    .replace(/^[^a-zA-Z_$]+/, '');
  if (!ident || JS_RESERVED_WORDS.has(ident)) {
    ident = ident ? `run${ident.charAt(0).toUpperCase() + ident.slice(1)}Step` : 'runRoomStep';
  }
  return ident;
}

function synthesizeAutoCodeStubForNode(node, roomTitle = '', opts = {}) {
  if (!node || typeof node !== 'object') return '';
  if (!node.ai_layer || typeof node.ai_layer !== 'object') node.ai_layer = {};
  if (node.human_layer?.manual_override_lock && node.ai_layer.code_snippet) {
    return node.ai_layer.code_snippet;
  }
  if (node.ai_layer.code_snippet && String(node.ai_layer.code_snippet).trim().length > 10) {
    return node.ai_layer.code_snippet;
  }
  // V3.6 Hard Rule: No unsolicited code stub generation on capture/edit/render unless explicitly requested or building
  if (!opts || opts.explicit !== true) {
    return node.ai_layer.code_snippet || '';
  }
  const rawTitle = String(node.human_layer?.summary || node.title || node.id || '');
  const rawNotes = String(node.human_layer?.raw_notes || node.contents || '');
  const rm = roomTitle || node.ai_layer?.room_cluster || 'General';
  const fnName = toSafeJsIdentifier(rawTitle, rawNotes, rm);
  const desc = sanitizeRoomDisplayText(rawNotes || rawTitle, 'plain_english').slice(0, 110);
  const stub = `// Explicit output stub (${rm})\nfunction ${fnName}(input = {}) {\n  // Goal: ${desc}\n  return { ok: true, step: '${fnName}', input };\n}`;
  node.ai_layer.code_snippet = stub;
  return stub;
}

function getStickyFocusRoomAndNode(projNodes = null, goalRooms = null) {
  const pid = state.active_project_id || 'Auto_Pitcher';
  const nodes = Array.isArray(projNodes) ? projNodes : (typeof getProjectNodes === 'function' ? getProjectNodes(pid) : []);
  const rooms = Array.isArray(goalRooms) ? goalRooms : (state.goal_rooms || []).filter(r => !r.project_id || r.project_id === pid);
  const stickyNodeId = state.sticky_focus?.node_id || state.active_focus || state.activeFocusNodeId || null;
  const stickyNode = nodes.find(n => n.id === stickyNodeId) || nodes[0] || null;
  let stickyRoom = state.sticky_focus?.room_id ? rooms.find(r => r.room_id === state.sticky_focus.room_id) : null;
  if (!stickyRoom && stickyNode && typeof getGoalRoomForNode === 'function') {
    stickyRoom = getGoalRoomForNode(stickyNode, pid);
  }
  if (!stickyRoom) stickyRoom = (typeof getActiveFocusRoom === 'function' ? getActiveFocusRoom(pid) : rooms[0]) || rooms[0] || null;
  return { room: stickyRoom, node: stickyNode };
}

function getInspectedRoomAndNode(projNodes = null, goalRooms = null) {
  const pid = state.active_project_id || 'Auto_Pitcher';
  const nodes = Array.isArray(projNodes) ? projNodes : (typeof getProjectNodes === 'function' ? getProjectNodes(pid) : []);
  const rooms = Array.isArray(goalRooms) ? goalRooms : (state.goal_rooms || []).filter(r => !r.project_id || r.project_id === pid);
  const insNodeId = state.inspected_selection?.node_id || null;
  const insNode = insNodeId ? (nodes.find(n => n.id === insNodeId) || null) : null;
  let insRoom = state.inspected_selection?.room_id ? rooms.find(r => r.room_id === state.inspected_selection.room_id) : null;
  if (!insRoom && insNode && typeof getGoalRoomForNode === 'function') {
    insRoom = getGoalRoomForNode(insNode, pid);
  }
  if (!insRoom) insRoom = getStickyFocusRoomAndNode(nodes, rooms).room;
  return { room: insRoom, node: insNode || (insRoom ? nodes.find(n => (insRoom.contained_node_ids || []).includes(n.id)) : null) || null };
}

function renderV36SidebarFocusAnchor(activeRoom, focusNode) {
  const el = document.getElementById('v36_rail_focus');
  if (!el) return;
  const roomTitle = activeRoom ? activeRoom.goal_title : (focusNode?.ai_layer?.room_cluster || 'No Active Room');
  const roomStatus = activeRoom ? activeRoom.status : 'PROVISIONAL_UNAPPROVED';
  const focusTitle = focusNode ? sanitizeRoomDisplayText(humanizeSymbolName(focusNode.human_layer?.summary || focusNode.id)) : 'None selected';
  const focusRole = focusNode ? classifyNodeFlowRole(focusNode, activeRoom) : 'Idea';
  const canCommit = Boolean(activeRoom && roomStatus !== 'APPROVED_COMMITTED');
  const incup = typeof computeIncupBehaviorState === 'function' ? computeIncupBehaviorState(activeRoom, focusNode) : null;
  const incupHtml = incup ? `
    <div class="incup-behavior-strip" title="INCUP System Behaviors (Focus, Novelty, Challenge, Urgency, Passion/Bridges)">
      <span class="incup-pill" title="Interest: Active Focus"><strong>I</strong> ${escapeHtml(incup.interest)}</span>
      <span class="incup-pill" title="Novelty: Pending Captures/Questions"><strong>N</strong> ${incup.novelty}</span>
      <span class="incup-pill" title="Challenge: Frontier Question"><strong>C</strong> ${escapeHtml(incup.challenge)}</span>
      <span class="incup-pill" title="Urgency: Goal/Lean Engine"><strong>U</strong> ${incup.urgency}/10</span>
      <span class="incup-pill" title="Passion: Room-to-Project Bridges"><strong>P</strong> ${incup.passion}</span>
    </div>` : '';
  const bridgeBtn = focusNode && typeof openQuickPBridgePrompt === 'function'
    ? `<button type="button" class="secondary" onclick="openQuickPBridgePrompt('${focusNode.id}')" style="padding:2px 7px;font-size:0.62rem;" title="Propose human-approved P-bridge to connect this Room idea back to the Project">🌉 + P-Bridge</button>`
    : '';
  el.innerHTML = `
    <div class="v36-rail-heading"><span>🎯 Sticky Focus Anchor</span><span style="font-size:0.58rem;color:#1D4ED8;">${state.room_screen_lens === 'inspected' ? 'Viewing Selection' : 'Active'}</span></div>
    <div style="font-size:0.74rem;font-weight:800;color:#0F172A;cursor:pointer;" onclick="setRoomScreenLens('focus')">🫧 ${escapeHtml(roomTitle)}</div>
    <div style="font-size:0.66rem;color:#334155;">Node: <strong>${escapeHtml(focusTitle)}</strong> · <code>${escapeHtml(focusRole)}</code></div>
    ${incupHtml}
    <div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:2px;">
      ${state.room_screen_lens === 'inspected' ? `<button type="button" class="secondary" onclick="setRoomScreenLens('focus')" style="padding:2px 7px;font-size:0.62rem;">↩ Back to Focus</button>` : ''}
      ${canCommit ? `<button type="button" onclick="approveAndCommitGoalRoom('${activeRoom.room_id}')" style="padding:2px 7px;font-size:0.62rem;background:#15803D;color:#fff;font-weight:700;">✅ Approve &amp; Commit</button>` : ''}
      ${bridgeBtn}
      ${focusNode ? `<button type="button" class="secondary" onclick="skipUrgentNode('${focusNode.id}')" style="padding:2px 7px;font-size:0.62rem;">⏭️ Next Urgent</button>` : ''}
    </div>`;
}

function inspectRoomOrNode(opts = {}) {
  const pid = state.active_project_id || 'Auto_Pitcher';
  const nodes = typeof getProjectNodes === 'function' ? getProjectNodes(pid) : [];
  const rooms = (state.goal_rooms || []).filter(r => !r.project_id || r.project_id === pid);
  let roomId = opts.roomId || null;
  const nodeId = opts.nodeId || null;
  if (!roomId && nodeId) {
    const n = nodes.find(x => x.id === nodeId);
    const rm = n && typeof getGoalRoomForNode === 'function' ? getGoalRoomForNode(n, pid) : null;
    if (rm) roomId = rm.room_id;
  }
  if (!roomId) roomId = state.inspected_selection?.room_id || rooms[0]?.room_id || null;
  state.inspected_selection = { room_id: roomId, node_id: nodeId };
  state.room_screen_lens = 'inspected';
  if (typeof scheduleRender === 'function') scheduleRender('inspect_room_or_node');
  else if (typeof renderV36Wireframe === 'function') renderV36Wireframe();
}

function setRoomScreenLens(lens) {
  state.room_screen_lens = lens === 'inspected' ? 'inspected' : 'focus';
  if (typeof scheduleRender === 'function') scheduleRender('flip_screen_lens');
  else if (typeof renderV36Wireframe === 'function') renderV36Wireframe();
}

function pinInspectedAsStickyFocus() {
  const { room, node } = getInspectedRoomAndNode();
  const targetRoomId = room ? room.room_id : (state.sticky_focus?.room_id || null);
  const targetNodeId = node ? node.id : (state.sticky_focus?.node_id || null);
  state.sticky_focus = { room_id: targetRoomId, node_id: targetNodeId };
  if (targetRoomId) {
    state.active_focus_room_id = targetRoomId;
    if (typeof temp_focus_room_and_goal_resolution === 'function') {
      temp_focus_room_and_goal_resolution(targetRoomId, {}, false, state);
    }
  }
  if (targetNodeId) {
    state.active_focus = targetNodeId;
    state.activeFocusNodeId = targetNodeId;
    state.focusNodeId = targetNodeId;
    state.zone_pinned_id = targetNodeId;
  }
  state.room_screen_lens = 'focus';
  if (typeof commitStateChange === 'function') commitStateChange('pin_inspected_as_focus', { sync: false });
  else if (typeof scheduleRender === 'function') scheduleRender('pin_inspected_as_focus');
}

function toggleRawRoomNodes(roomId) {
  if (!state.raw_room_nodes_expanded) state.raw_room_nodes_expanded = {};
  const key = roomId || 'global';
  state.raw_room_nodes_expanded[key] = !state.raw_room_nodes_expanded[key];
  if (typeof scheduleRender === 'function') scheduleRender('toggle_raw_room_nodes');
  else if (typeof renderV36Wireframe === 'function') renderV36Wireframe();
}

function renderV36ScreenFlipBar(stickyRoom, stickyNode, inspectedRoom, inspectedNode) {
  const el = document.getElementById('v36_screen_flip_bar');
  if (!el) return;
  const lens = state.room_screen_lens === 'inspected' ? 'inspected' : 'focus';
  const focusLabel = stickyRoom ? stickyRoom.goal_title : (stickyNode ? sanitizeRoomDisplayText(humanizeSymbolName(stickyNode.human_layer?.summary || stickyNode.id)) : 'Sticky Focus');
  const selLabel = inspectedNode
    ? sanitizeRoomDisplayText(humanizeSymbolName(inspectedNode.human_layer?.summary || inspectedNode.id))
    : (inspectedRoom ? inspectedRoom.goal_title : 'None selected');
  const canPin = Boolean(inspectedRoom || inspectedNode) && (
    (inspectedRoom?.room_id !== stickyRoom?.room_id) ||
    (inspectedNode?.id && inspectedNode.id !== stickyNode?.id)
  );
  el.innerHTML = `
    <div class="v36-flip-tabs" role="tablist" aria-label="Room Screen Lens">
      <button type="button" class="v36-flip-btn${lens === 'focus' ? ' active' : ''}" onclick="setRoomScreenLens('focus')">🎯 Sticky Focus Room <span style="opacity:0.75;font-weight:500;">(${escapeHtml(String(focusLabel).slice(0, 24))})</span></button>
      <button type="button" class="v36-flip-btn${lens === 'inspected' ? ' active' : ''}" onclick="setRoomScreenLens('inspected')">🔍 Selected Node / Room <span style="opacity:0.75;font-weight:500;">(${escapeHtml(String(selLabel).slice(0, 24))})</span></button>
    </div>
    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
      ${canPin ? `<button type="button" onclick="pinInspectedAsStickyFocus()" style="padding:3px 9px;font-size:0.65rem;background:#1D4ED8;color:#fff;font-weight:700;border-radius:6px;">📌 Pin Selected as Focus</button>` : '<span style="font-size:0.63rem;color:var(--text-muted);">Focus locked while browsing</span>'}
      <button type="button" class="secondary" onclick="resetWorkspaceWindowLayout()" style="padding:2px 7px;font-size:0.62rem;" title="Reset moved/resized windows back to default layout">↺ Reset Layout</button>
    </div>`;
}

function renderV36SidebarGraphTree(projNodes, goalRooms, activeRoom) {
  const el = document.getElementById('v36_rail_graph_tree');
  if (!el) return;
  const orderMode = state.sidebar_tree_order === 'urgency' ? 'urgency' : 'logical';
  const isArchivedItem = n => Boolean(n && (n.archived || (n.resolved === true && n.lean_check?.status === 'VERIFIED')));
  const activeNodes = projNodes.filter(n => n && !isArchivedItem(n) && n.node_type !== 'raw_anchor');
  const activePid = state.active_project_id || 'Auto_Pitcher';
  const archivedNodes = (state.nodes || []).filter(n => n && (!n.project_id || n.project_id === activePid) && isArchivedItem(n));
  const inspectedRoomId = state.inspected_selection?.room_id || null;
  const inspectedNodeId = state.inspected_selection?.node_id || null;
  const stickyNodeId = state.sticky_focus?.node_id || state.active_focus || state.activeFocusNodeId;

  const roomsSorted = [...goalRooms].sort((a, b) => {
    if (orderMode === 'urgency') {
      const ua = Number((a.room_urgency_stats || computeGoalRoomUrgencyStats(a, projNodes)).urgency_score ?? 1);
      const ub = Number((b.room_urgency_stats || computeGoalRoomUrgencyStats(b, projNodes)).urgency_score ?? 1);
      return ub - ua;
    }
    return (a.layer_index ?? 0) - (b.layer_index ?? 0);
  });

function toggleFolderCollapse(roomId) {
  if (!state.collapsed_room_clusters || typeof state.collapsed_room_clusters !== 'object') {
    state.collapsed_room_clusters = {};
  }
  const key = String(roomId || '');
  if (!key) return;
  state.collapsed_room_clusters[key] = !state.collapsed_room_clusters[key];
  if (typeof scheduleRender === 'function') scheduleRender('toggle_folder_collapse');
  else if (typeof renderV36Wireframe === 'function') renderV36Wireframe();
}

  const foldersHtml = roomsSorted.map(rm => {
    const isAct = (state.room_screen_lens === 'inspected' && inspectedRoomId)
      ? (inspectedRoomId === rm.room_id)
      : (activeRoom && activeRoom.room_id === rm.room_id);
    const stats = rm.room_urgency_stats || computeGoalRoomUrgencyStats(rm, projNodes);
    const roomUrg = Number(stats.urgency_score ?? stats.max_urgency ?? 1);
    const rawMembers = activeNodes.filter(n => (rm.contained_node_ids || []).includes(n.id));
    const orderedMembers = orderMode === 'urgency'
      ? [...rawMembers].sort((a, b) => getV36NodeOrderScore(b) - getV36NodeOrderScore(a))
      : sortNodesLogicalOrder(rawMembers, rm);

    // Active room stays expanded on startup unless explicitly collapsed
    const hasExplicitCollapse = state.collapsed_room_clusters && Object.prototype.hasOwnProperty.call(state.collapsed_room_clusters, rm.room_id);
    const isCollapsed = hasExplicitCollapse ? Boolean(state.collapsed_room_clusters[rm.room_id]) : (!isAct && roomsSorted.length > 3);

    const nodesHtml = isCollapsed ? '' : orderedMembers.map(n => {
      if (isPlainIdeaNode(n) && !(Array.isArray(n.logic_contract?.unbound_ifs) && n.logic_contract.unbound_ifs.length > 0)) stripPlainIdeaUrgency(n);
      const isInspected = state.room_screen_lens === 'inspected' && n.id === inspectedNodeId;
      const isSticky = n.id === stickyNodeId;
      const role = classifyNodeFlowRole(n, rm);
      const cleanLabel = sanitizeRoomDisplayText(humanizeSymbolName(n.human_layer?.summary || n.id));
      return `<div class="v36-tree-node-row${isInspected || isSticky ? ' active-node' : ''}" onclick="event.stopPropagation(); inspectRoomOrNode({ roomId: '${rm.room_id}', nodeId: '${n.id}' })">
        <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${isSticky ? '🎯 ' : ''}${escapeHtml(cleanLabel)}</span>
        <span style="font-size:0.59rem;color:#475569;flex-shrink:0;">${escapeHtml(role)}</span>
      </div>`;
    }).join('');

    return `<div class="v36-tree-folder${isAct ? ' active-room' : ''}">
      <div class="v36-tree-folder-hdr" onclick="inspectRoomOrNode({ roomId: '${rm.room_id}' })">
        <span style="display:flex;align-items:center;gap:4px;min-width:0;overflow:hidden;">
          <button type="button" class="v37-folder-chevron" onclick="event.stopPropagation(); toggleFolderCollapse('${rm.room_id}')" title="${isCollapsed ? 'Expand folder' : 'Collapse folder'}">${isCollapsed ? '▸' : '▾'}</button>
          <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">📁 ${escapeHtml(rm.goal_title)}</span>
        </span>
        <span style="font-size:0.6rem;color:${roomUrg >= 7 ? '#B91C1C' : '#1E40AF'};flex-shrink:0;">⚡${roomUrg}/10 · ${orderedMembers.length}</span>
      </div>
      ${isCollapsed ? '' : (nodesHtml || '<div style="font-size:0.61rem;color:var(--text-muted);margin-top:2px;">No active nodes</div>')}
    </div>`;
  }).join('');

  const archivedHtml = state.sidebar_show_archived
    ? `<div style="margin-top:4px;display:flex;flex-direction:column;gap:3px;">${archivedNodes.length ? archivedNodes.map(n => `<div class="v36-tree-node-row" onclick="selectFocus('${n.id}')"><span>📦 ${escapeHtml(humanizeSymbolName(n.human_layer?.summary || n.id))}</span><span style="font-size:0.58rem;color:#15803D;">VERIFIED</span></div>`).join('') : '<div style="font-size:0.61rem;color:var(--text-muted);">No archived items</div>'}</div>`
    : '';

  el.innerHTML = `
    <div class="v36-rail-heading">
      <span>🌲 Graph Tree</span>
      <button type="button" class="secondary" onclick="toggleSidebarTreeOrder()" style="padding:1px 6px;font-size:0.59rem;">${orderMode === 'logical' ? 'Logical Order' : 'Urgency Order'}</button>
    </div>
    <div style="display:flex;flex-direction:column;gap:4px;">${foldersHtml || '<div style="font-size:0.64rem;color:var(--text-muted);">No Goal Rooms yet.</div>'}</div>
    <div style="display:flex;justify-content:space-between;align-items:center;margin-top:3px;">
      <button type="button" class="secondary" onclick="toggleSidebarArchivedBucket()" style="padding:2px 7px;font-size:0.6rem;width:100%;">📦 Archived (${archivedNodes.length}) ${state.sidebar_show_archived ? '▴' : '▾'}</button>
    </div>
    ${archivedHtml}`;
}

function renderV36SidebarEmotionRollup(activeRoom, projNodes) {
  const el = document.getElementById('v36_rail_emotion');
  if (!el) return;
  if (!activeRoom) {
    el.innerHTML = `<div class="v36-rail-heading"><span>🔥 Emotion Rollup</span></div><div style="font-size:0.65rem;color:var(--text-muted);">Select a Goal Room to inspect room-scoped urgency &amp; Lean rollups.</div>`;
    return;
  }
  const stats = activeRoom.room_urgency_stats || computeGoalRoomUrgencyStats(activeRoom, projNodes);
  const urg = Number(stats.urgency_score ?? stats.max_urgency ?? 1);
  const rawDrivers = Array.isArray(stats.drivers) && stats.drivers.length ? stats.drivers : ['Nominal'];
  const drivers = rawDrivers.map(d => typeof formatSte100Text === 'function' ? formatSte100Text(d) : d);
  const compHtml = (isConsoleBridgeEnabled() && state.console_completeness)
    ? (() => {
        const comp = state.console_completeness;
        const topNext = comp.whats_next && comp.whats_next[0];
        return `<div style="margin-top:6px;padding-top:6px;border-top:1px dashed var(--border-color);font-size:0.62rem;">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong>🧭 What's Next / Missing</strong>
            <span style="font-weight:700;color:${comp.completeness_score >= 80 ? '#15803D' : '#B45309'};">${comp.completeness_score}% (${comp.covered_stage_count}/${comp.total_stages})</span>
          </div>
          ${comp.missing_stages.length ? `<div style="color:#B91C1C;margin-top:2px;">Missing: ${escapeHtml(comp.missing_stages.map(s => s.label).join(', '))}</div>` : ''}
          ${topNext ? `<div style="color:#334155;margin-top:2px;">Next: ${escapeHtml(topNext.title)}</div>` : ''}
        </div>`;
      })()
    : '';
  el.innerHTML = `
    <div class="v36-rail-heading"><span>🔥 Emotion Rollup</span><span style="color:${urg >= 7 ? '#DC2626' : (urg >= 4 ? '#B45309' : '#15803D')};">⚡${urg}/10</span></div>
    <div style="font-size:0.64rem;color:#334155;">Lean Fails: <strong>${stats.failed_lean_count || 0}</strong> · Contradictions: <strong>${stats.contradiction_count || 0}</strong> · Co-Thought: <strong>${stats.pending_co_thought_count || 0}</strong></div>
    <div style="font-size:0.62rem;color:#475569;">${drivers.map(d => escapeHtml(d)).join(' · ')}</div>
    <button type="button" class="secondary" onclick="runRoomEmotionAnalysis('${activeRoom.room_id}')" style="padding:2px 7px;font-size:0.62rem;background:#FFEDD5;color:#9A3412;border-color:#FDBA74;">🔥 Run Room Emotion</button>
    ${compHtml}`;
}

function renderV36CenterRoomBubble(activeRoom, projNodes, goalRooms, displayNode = null) {
  const el = document.getElementById('v36_room_bubble');
  if (!el) return;
  const sticky = typeof getStickyFocusRoomAndNode === 'function' ? getStickyFocusRoomAndNode(projNodes, goalRooms) : { room: null, node: null };
  const focusNode = displayNode || sticky.node || (typeof getActiveFocusNode === 'function' ? getActiveFocusNode() : null);

  const crumbEl = document.getElementById('header_focus_breadcrumb');
  if (crumbEl) {
    const rLabel = activeRoom ? sanitizeRoomDisplayText(activeRoom.goal_title) : (focusNode?.ai_layer?.room_cluster || 'Project');
    const nLabel = focusNode ? sanitizeRoomDisplayText(humanizeSymbolName(focusNode.human_layer?.summary || focusNode.id)) : 'Select a folder or card';
    crumbEl.textContent = `🎯 ${rLabel} → ${nLabel}`;
  }

  if (!activeRoom && !focusNode) {
    el.className = 'v36-room-bubble v37-now-hero';
    el.innerHTML = `
      <div class="now-eyebrow">⚡ THE NOW</div>
      <div class="now-title">No Active Focus Yet</div>
      <div class="now-purpose-box"><strong>What It Does:</strong> Select a folder on the left or paste a thought into Penny AI Chat on the right to start.</div>`;
    return;
  }

  const roomTitle = activeRoom ? sanitizeRoomDisplayText(activeRoom.goal_title) : sanitizeRoomDisplayText(focusNode?.ai_layer?.room_cluster || 'General');
  const roomStatus = activeRoom ? activeRoom.status : 'PROVISIONAL_UNAPPROVED';
  el.className = `v36-room-bubble v37-now-hero${roomStatus === 'APPROVED_COMMITTED' ? ' committed' : ''}`;
  const stats = activeRoom?.room_urgency_stats || (activeRoom ? computeGoalRoomUrgencyStats(activeRoom, projNodes) : {});
  const urg = Number(stats.urgency_score ?? stats.max_urgency ?? focusNode?.urgency ?? 2);
  const spanStr = Array.isArray(activeRoom?.span_3d) ? activeRoom.span_3d.map(r => `[${r[0]},${r[1]}]`).join('×') : '[0,0]';
  const pointers = Array.isArray(activeRoom?.pointer_tree_to_rooms) ? activeRoom.pointer_tree_to_rooms : [];
  const otherRooms = (goalRooms || []).filter(r => !activeRoom || r.room_id !== activeRoom.room_id);
  const pointerEntries = pointers.length
    ? pointers.map(p => ({ target_room_id: p.target_room_id, shared_node_ids: p.shared_node_ids || [] }))
    : otherRooms.map(r => ({
        target_room_id: r.room_id,
        shared_node_ids: ((activeRoom?.shared_node_ids) || []).filter(sid => (r.contained_node_ids || []).includes(sid))
      })).filter(p => p.shared_node_ids.length > 0 || otherRooms.length <= 4);

  const pointersHtml = pointerEntries.map(p => {
    const tr = (goalRooms || []).find(r => r.room_id === p.target_room_id);
    if (!tr) return '';
    const firstShared = p.shared_node_ids[0] || tr.contained_node_ids?.[0] || '';
    const sharedCnt = p.shared_node_ids.length;
    return `<button type="button" class="v36-boundary-pointer-chip"
      onmouseenter="previewBoundaryPointer('${tr.room_id}', '${firstShared}')"
      onmouseleave="clearBoundaryPointerPreview()"
      onclick="inspectRoomOrNode({ roomId: '${tr.room_id}' })">↗ ${escapeHtml(tr.goal_title)}${sharedCnt ? ` (${sharedCnt})` : ''}</button>`;
  }).join('');

  let previewHtml = '';
  if (state.hovered_boundary_pointer && state.hovered_boundary_pointer.room_id) {
    const tr = (goalRooms || []).find(r => r.room_id === state.hovered_boundary_pointer.room_id);
    const sn = (projNodes || []).find(n => n.id === state.hovered_boundary_pointer.node_id);
    if (tr) {
      const snTitle = sn ? sanitizeRoomDisplayText(humanizeSymbolName(sn.human_layer?.summary || sn.id)) : (tr.contained_node_ids?.[0] || 'Room entry');
      const frame = sn && sn.room_frames && sn.room_frames[tr.room_id] ? ` — ${sanitizeRoomDisplayText(sn.room_frames[tr.room_id])}` : '';
      previewHtml = `<div class="v36-pointer-preview-card"><strong>🔭 Pointer Preview → ${escapeHtml(tr.goal_title)}</strong> · Shared: <em>${escapeHtml(snTitle)}${escapeHtml(frame)}</em></div>`;
    }
  }

  const members = activeRoom
    ? (projNodes || []).filter(n => n && (activeRoom.contained_node_ids || []).includes(n.id) && !n.archived)
    : (focusNode ? [focusNode] : []);
  const focusTitle = focusNode ? sanitizeRoomDisplayText(humanizeSymbolName(focusNode.human_layer?.summary || focusNode.id)) : roomTitle;
  const focusRole = focusNode ? classifyNodeFlowRole(focusNode, activeRoom) : 'Room';
  const steAllowed = !focusNode || (typeof isSteTargetAllowed === 'function' ? isSteTargetAllowed(focusNode, 'derived') : true);
  const steFmt = (txt) => (steAllowed && typeof formatSte100Text === 'function') ? formatSte100Text(txt) : String(txt || '');

  const rawWhatItDoes = (focusNode && (focusNode.story_meaning?.plain_meaning || focusNode.ai_explanation || focusNode.human_layer?.raw_notes))
    || activeRoom?.resolution_artifact?.plain_english_summary
    || activeRoom?.resolution_artifact?.ai_logic
    || `This room organizes ${members.length} connected item(s) toward "${roomTitle}".`;
  const whatItDoes = steFmt(sanitizeRoomDisplayText(rawWhatItDoes));

  const oneHopLinks = focusNode && typeof getOneHopNeighbors === 'function' ? getOneHopNeighbors(focusNode) : [];
  const linksHtml = oneHopLinks.slice(0, 5).map(nb =>
    `<button type="button" class="v36-boundary-pointer-chip" onclick="inspectRoomOrNode({ nodeId: '${nb.id}' })">🔗 ${escapeHtml(sanitizeRoomDisplayText(humanizeSymbolName(nb.human_layer?.summary || nb.id)))}</button>`
  ).join('');
  const lc = focusNode && focusNode.logic_contract ? focusNode.logic_contract : null;
  const vennRooms = focusNode && Array.isArray(focusNode.room_memberships) && focusNode.room_memberships.length > 1
    ? focusNode.room_memberships.map(m => {
        const rmObj = (goalRooms || []).find(r => r.room_id === m.room_id);
        return rmObj ? `<span class="tag" style="font-size:0.59rem;background:#EDE9FE;color:#5B21B6;">🫧 Shared Venn: ${escapeHtml(rmObj.goal_title)}</span>` : '';
      }).filter(Boolean).join('')
    : '';
  const contractChipsHtml = lc
    ? [
        ...(lc.if_inputs || []).map(x => {
          const isMissing = (lc.unbound_ifs || []).includes(x);
          return `<span class="tag" style="font-size:0.59rem;background:${isMissing ? '#FEE2E2' : '#E0F2FE'};color:${isMissing ? '#991B1B' : '#0369A1'};">${isMissing ? '❓ Missing IF: ' : 'IF: '}${escapeHtml(x)}</span>`;
        }),
        ...(lc.then_outputs || []).map(x =>
          `<span class="tag" style="font-size:0.59rem;background:#DCFCE7;color:#166534;">THEN: ${escapeHtml(x)}</span>`
        )
      ].join('')
    : '';

  const inheritedConstraints = focusNode && typeof resolveInheritedConstraintsForNode === 'function'
    ? resolveInheritedConstraintsForNode(focusNode, projNodes)
    : [];
  const activeRulesText = focusNode
    ? steFmt(String(focusNode.human_notes || '').trim() || 'No explicit rules locked yet.')
    : 'Select a card to inspect rules.';

  const openQuestions = members.map(m => sanitizeRoomDisplayText(m.question || m.cognitive?.active_question || '')).filter(Boolean);
  const conflictMember = focusNode?.conflict_reason ? focusNode : members.find(m => m.conflict_reason);
  const failedMember = focusNode?.lean_check?.status === 'FAILED' ? focusNode : members.find(m => m.lean_check?.status === 'FAILED');
  const provisionalCount = members.filter(m => !m.approved && !m.resolved).length;

  const statusDetail = conflictMember
    ? `⚠️ Conflict on "${sanitizeRoomDisplayText(conflictMember.human_layer?.summary || conflictMember.id)}": ${steFmt(sanitizeRoomDisplayText(conflictMember.conflict_reason))}`
    : (failedMember
      ? `🔴 Verification fail on "${sanitizeRoomDisplayText(failedMember.human_layer?.summary || failedMember.id)}": ${steFmt(sanitizeRoomDisplayText(failedMember.lean_check?.errors?.[0] || 'Needs valid spec'))}`
      : (focusNode?.question
        ? `❓ Open question: ${steFmt(sanitizeRoomDisplayText(focusNode.question))}`
        : (openQuestions[0]
          ? `❓ Open question: ${steFmt(openQuestions[0])}`
          : (provisionalCount > 0
            ? `🟡 ${provisionalCount} provisional item(s) waiting for your review.`
            : '✅ Verified with no open blockers.'))));

  const incup = typeof computeIncupBehaviorState === 'function' ? computeIncupBehaviorState(activeRoom, focusNode, projNodes) : null;
  const incupHtml = incup ? `
    <div class="incup-behavior-strip" title="INCUP System Behaviors (Focus, Novelty, Challenge, Urgency, Passion/Bridges)">
      <span class="incup-pill" title="Interest: Active Focus"><strong>I</strong> ${escapeHtml(incup.interest)}</span>
      <span class="incup-pill" title="Novelty: Pending Captures/Questions"><strong>N</strong> ${incup.novelty}</span>
      <span class="incup-pill" title="Challenge: Frontier Question"><strong>C</strong> ${escapeHtml(incup.challenge)}</span>
      <span class="incup-pill" title="Urgency: Goal/Lean Engine"><strong>U</strong> ${incup.urgency}/10</span>
      <span class="incup-pill" title="Passion: Room-to-Project Bridges"><strong>P</strong> ${incup.passion}</span>
    </div>` : '';

  const bridgeBtn = focusNode && typeof openQuickPBridgePrompt === 'function'
    ? `<button type="button" class="secondary" onclick="openQuickPBridgePrompt('${focusNode.id}')" style="padding:3px 8px;font-size:0.65rem;" title="Propose human-approved P-bridge back to main Project">🌉 + P-Bridge</button>`
    : '';

  el.innerHTML = `
    <div class="now-header-row">
      <div style="display:flex;flex-direction:column;gap:3px;min-width:0;">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
          <span class="now-eyebrow">⚡ THE NOW</span>
          <span class="tag" style="font-size:0.61rem;background:#E0E7FF;color:#3730A3;">📁 ${escapeHtml(roomTitle)}</span>
          <span class="tag" style="font-size:0.61rem;background:#DBEAFE;color:#1E40AF;">${escapeHtml(focusRole)} · ${escapeHtml(roomStatus === 'APPROVED_COMMITTED' ? 'Committed' : 'In Progress')}</span>
          <span class="tag" style="font-size:0.61rem;background:${urg >= 7 ? '#FEE2E2' : '#FEF3C7'};color:${urg >= 7 ? '#991B1B' : '#92400E'};">⚡${urg}/10</span>
          ${getJargonLevel() === 'tech_talk' ? `<span class="span-3d-chip">z:${activeRoom?.layer_index ?? 0} · span_3d ${escapeHtml(spanStr)}</span>` : ''}
        </div>
        <div class="now-title">${escapeHtml(focusTitle)}</div>
      </div>
      <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center;">
        ${activeRoom && roomStatus !== 'APPROVED_COMMITTED' ? `<button type="button" onclick="approveAndCommitGoalRoom('${activeRoom.room_id}')" style="padding:4px 10px;font-size:0.68rem;background:#15803D;color:#fff;font-weight:700;">✅ Approve &amp; Commit</button>` : ''}
        ${focusNode ? `<button type="button" class="secondary" onclick="skipUrgentNode('${focusNode.id}')" style="padding:4px 8px;font-size:0.66rem;">⏭️ Next Urgent</button>` : ''}
        ${bridgeBtn}
        <button type="button" class="secondary" onclick="reframeWholeGraphFromRawImmutable({ re_split: false }, state)" style="padding:4px 8px;font-size:0.66rem;">🔄 Re-Frame</button>
      </div>
    </div>
    ${incupHtml}
    <div class="now-purpose-box">
      <div class="now-section-label">1. What It Does</div>
      <div>${escapeHtml(whatItDoes)}</div>
    </div>
    <div class="now-details-grid">
      <div class="now-detail-card">
        <div class="now-section-label">2A. Connections &amp; Pointers</div>
        <div class="v36-boundary-pointers-row">${linksHtml || pointersHtml || '<span style="font-size:0.63rem;color:var(--text-muted);">No direct links yet.</span>'}</div>
        ${linksHtml && pointersHtml ? `<div class="v36-boundary-pointers-row" style="margin-top:4px;">${pointersHtml}</div>` : ''}
        ${contractChipsHtml ? `<div class="v36-boundary-pointers-row" style="margin-top:4px;gap:4px;">${contractChipsHtml}</div>` : ''}
        ${vennRooms ? `<div class="v36-boundary-pointers-row" style="margin-top:4px;gap:4px;">${vennRooms}</div>` : ''}
        ${previewHtml}
      </div>
      <div class="now-detail-card">
        <div class="now-section-label">2B. Rules &amp; span_3d Constraints</div>
        <div style="font-size:0.66rem;color:#1E293B;">${escapeHtml(activeRulesText)}</div>
        ${inheritedConstraints.length ? `<div style="margin-top:4px;font-size:0.62rem;color:#3730A3;"><strong>Inherited:</strong> ${inheritedConstraints.map(c => escapeHtml(`${c.title} (${c.via})`)).join(', ')}</div>` : ''}
      </div>
      <div class="now-detail-card">
        <div class="now-section-label">2C. Status &amp; Blockers</div>
        <div style="font-size:0.66rem;color:#1E293B;">${escapeHtml(statusDetail)}</div>
        ${focusNode?.ai_layer?.source_pointer ? `<div style="margin-top:4px;font-size:0.61rem;color:var(--text-muted);">Source: <code>${escapeHtml(focusNode.ai_layer.source_pointer)}</code></div>` : ''}
      </div>
    </div>`;
}

function renderV36RoomInternalFlow(activeRoom, projNodes) {
  const el = document.getElementById('v36_room_flow_stage');
  if (!el) return;
  const members = activeRoom
    ? projNodes.filter(n => n && (activeRoom.contained_node_ids || []).includes(n.id) && !n.archived)
    : projNodes.filter(n => n && !n.archived && n.node_type !== 'raw_anchor').slice(0, 8);
  const buckets = { Idea: [], In: [], Function: [], Out: [] };
  sortNodesLogicalOrder(members, activeRoom).forEach(n => {
    if (isPlainIdeaNode(n) && !(Array.isArray(n.logic_contract?.unbound_ifs) && n.logic_contract.unbound_ifs.length > 0)) stripPlainIdeaUrgency(n);
    buckets[classifyNodeFlowRole(n, activeRoom)].push(n);
  });

  const renderCondensedCol = (title, items) => {
    const chips = items.slice(0, 4).map(n => {
      const label = sanitizeRoomDisplayText(humanizeSymbolName(n.human_layer?.summary || n.id));
      return `<div class="v36-io-chip" onclick="inspectRoomOrNode({ roomId: '${activeRoom?.room_id || ''}', nodeId: '${n.id}' })">${escapeHtml(label)}</div>`;
    }).join('');
    const more = items.length > 4 ? `<div style="font-size:0.6rem;color:var(--text-muted);">+${items.length - 4} more</div>` : '';
    return `<div class="v36-io-col">
      <div style="font-size:0.64rem;font-weight:800;color:#1E3A8A;">${title} (${items.length})</div>
      ${chips || '<div style="font-size:0.62rem;color:var(--text-muted);">—</div>'}
      ${more}
    </div>`;
  };

  const roomKey = activeRoom?.room_id || 'global';
  const rawExpanded = Boolean(state.raw_room_nodes_expanded && state.raw_room_nodes_expanded[roomKey]);
  const showTechCoords = getJargonLevel() === 'tech_talk';

  const renderBucket = (roleKey, title) => {
    const items = buckets[roleKey] || [];
    const cardsHtml = items.map(n => {
      const sp = n.human_layer?.spatial_pos || { x: 0, y: 0, z: 0 };
      const zVal = Number(sp.z ?? 0);
      const isFocus = n.id === (state.inspected_selection?.node_id || state.sticky_focus?.node_id || state.active_focus);
      const leanSt = n.lean_check?.status || 'UNCHECKED';
      const cleanTitle = sanitizeRoomDisplayText(humanizeSymbolName(n.human_layer?.summary || n.id));
      return `<div class="v36-flow-node-card${isFocus ? ' active-node' : ''}" onclick="inspectRoomOrNode({ roomId: '${activeRoom?.room_id || ''}', nodeId: '${n.id}' })">
        <div style="font-weight:700;color:#0F172A;">${escapeHtml(cleanTitle)}</div>
        ${showTechCoords ? `<div style="font-size:0.58rem;color:#475569;margin-top:2px;">[${Math.round(sp.x || 0)}, ${Math.round(sp.y || 0)}, z:${zVal}] · Lean:${escapeHtml(leanSt)}</div>` : ''}
      </div>`;
    }).join('');
    return `<div class="v36-flow-col">
      <div class="v36-flow-col-title"><span>${title} (${items.length})</span></div>
      ${cardsHtml || '<div style="font-size:0.6rem;color:var(--text-muted);">—</div>'}
    </div>`;
  };

  el.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
      <strong style="font-size:0.74rem;color:#1E3A8A;">3. Inputs &amp; Outputs Flow</strong>
      <button type="button" class="secondary" onclick="toggleRawRoomNodes('${roomKey}')" style="padding:2px 8px;font-size:0.63rem;font-weight:700;">
        ${rawExpanded ? `▾ Hide Raw Room Nodes (${members.length})` : `📦 Show Raw Room Nodes (${members.length})`}
      </button>
    </div>
    <div class="v36-io-summary-grid">
      ${renderCondensedCol('📥 Inputs', [...buckets.In, ...buckets.Idea])}
      ${renderCondensedCol('⚙️ Core Functions', buckets.Function)}
      ${renderCondensedCol('📤 Outputs', buckets.Out)}
    </div>
    ${rawExpanded ? `
      <div class="v36-flow-pipeline" style="margin-top:6px;">
        ${renderBucket('Idea', '💡 Idea')}
        <div class="v36-flow-logic-bridge"><span>→</span></div>
        ${renderBucket('In', '📥 In')}
        <div class="v36-flow-logic-bridge"><span>→</span></div>
        ${renderBucket('Function', '⚙️ Function')}
        <div class="v36-flow-logic-bridge"><span>→</span></div>
        ${renderBucket('Out', '📤 Out')}
      </div>` : ''}`;
}

function renderV36BottomLeanYamlPanels(activeRoom, focusNode) {
  const el = document.getElementById('v36_bottom_lean_yaml');
  if (!el) return;
  if (focusNode && typeof ensureV36SettledNodeFields === 'function') {
    ensureV36SettledNodeFields(focusNode);
  }
  const existingOutput = focusNode ? (focusNode.ai_layer?.code_snippet || '') : '';
  const steAllowed = !focusNode || (typeof isSteTargetAllowed === 'function' ? isSteTargetAllowed(focusNode, 'derived') : true);
  const steFmt = (txt) => (steAllowed && typeof formatSte100Text === 'function') ? formatSte100Text(txt) : String(txt || '');

  const rawLeanText = focusNode?.lean_code
    || focusNode?.tri_modal?.lean_code
    || activeRoom?.resolution_artifact?.lean_proof_check?.symbols?.join(', ')
    || `structure RoomSpec where\n  human_intent : Prop\n  ai_invariant : human_intent -> Prop`;
  const leanDocHeader = (focusNode && steAllowed)
    ? `/-- ASD-STE100: ${steFmt(focusNode.human_layer?.summary || focusNode.id)}. ${steFmt(focusNode.ai_explanation || focusNode.human_layer?.raw_notes || '').slice(0, 110)} -/\n`
    : '';
  const leanText = leanDocHeader + rawLeanText;
  const leanStatus = activeRoom?.resolution_artifact?.lean_proof_check?.status || focusNode?.lean_check?.status || 'UNCHECKED';

  const inheritedConstraints = focusNode && typeof resolveInheritedConstraintsForNode === 'function'
    ? resolveInheritedConstraintsForNode(focusNode)
    : [];
  const anchors = Array.isArray(focusNode?.placement_anchors) ? focusNode.placement_anchors : ['body'];
  const anchorValue = anchors.includes('top') && anchors.includes('bottom') ? 'top,bottom' : (anchors[0] || 'body');
  const gcStatus = focusNode?.gc_status || 'active';
  const outputTarget = focusNode?.output_target || 'formal_spec';

  const lc = focusNode && focusNode.logic_contract ? focusNode.logic_contract : {};
  const vennRoomTitles = focusNode && Array.isArray(focusNode.room_memberships)
    ? focusNode.room_memberships.map(m => m.room_id).filter(Boolean)
    : [];
  const yamlLines = [
    `id: "${focusNode ? focusNode.id : 'none'}"`,
    `room: "${activeRoom ? activeRoom.goal_title : 'Unscoped'}"`,
    `status: ${activeRoom ? activeRoom.status : 'PROVISIONAL_UNAPPROVED'}`,
    `output_target: ${outputTarget}`,
    `anchors: [${anchors.join(', ')}]`,
    `gc_status: ${gcStatus}`,
    `if_inputs: [${(lc.if_inputs || []).map(x => `"${String(x).replace(/"/g, '\\"')}"`).join(', ')}]`,
    `do_action: "${steFmt(lc.do_action || '').replace(/"/g, '\\"')}"`,
    `then_outputs: [${(lc.then_outputs || []).map(x => `"${String(x).replace(/"/g, '\\"')}"`).join(', ')}]`,
    `unbound_ifs: [${(lc.unbound_ifs || []).map(x => `"${String(x).replace(/"/g, '\\"')}"`).join(', ')}]`,
    `shared_venn_rooms: [${vennRoomTitles.map(x => `"${String(x).replace(/"/g, '\\"')}"`).join(', ')}]`,
    `summary_ste100: "${steFmt(focusNode ? (focusNode.human_layer?.summary || focusNode.id) : 'none').replace(/"/g, '\\"')}"`,
    `purpose_ste100: "${steFmt(focusNode ? (focusNode.ai_explanation || focusNode.human_layer?.raw_notes || '') : '').slice(0, 140).replace(/"/g, '\\"')}"`,
    `inherited_constraints: [${inheritedConstraints.map(c => `"${c.title} (${c.via})"`).join(', ')}]`,
    `lean_status: ${leanStatus}`,
    `raw_immutable_hash: "${focusNode?.raw_immutable?.content_hash ? String(focusNode.raw_immutable.content_hash).slice(0, 12) : 'frozen'}"`
  ].join('\n');

  const nodeControlsHtml = focusNode ? `
    <div class="v36-component-controls">
      <label>Target:
        <select onchange="setNodeOutputTarget('${focusNode.id}', this.value)">
          <option value="formal_spec"${outputTarget === 'formal_spec' ? ' selected' : ''}>Formal Spec (STE)</option>
          <option value="code"${outputTarget === 'code' ? ' selected' : ''}>Code</option>
          <option value="report"${outputTarget === 'report' ? ' selected' : ''}>Report (STE)</option>
          <option value="creative"${outputTarget === 'creative' ? ' selected' : ''}>Creative (No STE)</option>
        </select>
      </label>
      <label>Anchors:
        <select onchange="setNodePlacementAnchors('${focusNode.id}', this.value)">
          <option value="body"${anchorValue === 'body' ? ' selected' : ''}>Body</option>
          <option value="top"${anchorValue === 'top' ? ' selected' : ''}>Top</option>
          <option value="bottom"${anchorValue === 'bottom' ? ' selected' : ''}>Bottom</option>
          <option value="top,bottom"${anchorValue === 'top,bottom' ? ' selected' : ''}>Top + Bottom (1 Node)</option>
        </select>
      </label>
      <button type="button" class="secondary" onclick="toggleNodeQuarantine('${focusNode.id}', 'Manual GC review')" style="padding:1px 6px;font-size:0.6rem;">
        ${gcStatus === 'quarantined' ? '♻️ Restore from GC' : '🧹 Quarantine (GC)'}
      </button>
    </div>` : '';

  const outputPanelHtml = focusNode ? `
    <div class="v36-bottom-code-panel v36-auto-code-preview">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
        <strong style="font-size:0.7rem;">3. 📦 Output Artifact (${escapeHtml(outputTarget)})</strong>
        <button type="button" class="secondary" onclick="generateNodeOutputExplicit('${focusNode.id}')" style="padding:1px 7px;font-size:0.6rem;">⚙️ Generate Output Stub</button>
      </div>
      ${existingOutput
        ? `<pre class="v36-bottom-code-pre">${escapeHtml(existingOutput)}</pre>`
        : `<div style="font-size:0.63rem;color:var(--text-muted);padding:4px 0;">No output generated yet (unsolicited code stubs disabled — click Generate or run Build).</div>`}
    </div>` : '';

  const steMeaningText = (focusNode && focusNode.lean_check && focusNode.lean_check.ste_back_translation && focusNode.lean_check.ste_back_translation.ste_sentence)
    || (isConsoleBridgeEnabled() && rawLeanText && typeof window.ExocortexEngine.translateLeanToSteDeterministic === 'function'
      ? (window.ExocortexEngine.translateLeanToSteDeterministic(rawLeanText).ste_sentence || '')
      : '');
  const leanBadgeLabel = (leanStatus === 'VERIFIED' && focusNode?.lean_check?.backend === 'lean4')
    ? 'VERIFIED · Lean 4'
    : (leanStatus === 'VERIFIED' ? 'PRECHECK_ONLY' : leanStatus);

  el.innerHTML = `
    ${outputPanelHtml}
    <div class="v36-bottom-code-panel">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
        <strong style="font-size:0.7rem;">4. 🧾 YAML Spec ${gcStatus === 'quarantined' ? '<span class="v36-gc-badge">QUARANTINED</span>' : ''}</strong>
        <button type="button" class="secondary" onclick="toggleV36BottomPanel('yaml')" style="padding:1px 7px;font-size:0.6rem;">${state.hide_yaml_panel ? 'Show' : 'Hide'}</button>
      </div>
      ${nodeControlsHtml}
      ${state.hide_yaml_panel ? '<div style="font-size:0.62rem;color:var(--text-muted);">YAML Spec collapsed (click Show to inspect)</div>' : `<pre class="v36-bottom-code-pre">${escapeHtml(yamlLines)}</pre>`}
    </div>
    <div class="v36-bottom-code-panel">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
        <strong style="font-size:0.7rem;">5. 📐 Lean 4 Proof (${escapeHtml(leanBadgeLabel)})</strong>
        <div style="display:flex;gap:4px;align-items:center;">
          ${focusNode ? `<button type="button" onclick="verifyLeanNodeCode('${focusNode.id}')" style="padding:1px 7px;font-size:0.6rem;background:#4F46E5;color:#fff;">🔬 Verify with Lean 4</button>` : ''}
          <button type="button" class="secondary" onclick="toggleV36BottomPanel('lean')" style="padding:1px 7px;font-size:0.6rem;">${state.hide_lean_panel ? 'Show' : 'Hide'}</button>
        </div>
      </div>
      ${state.hide_lean_panel
        ? '<div style="font-size:0.62rem;color:var(--text-muted);">Lean 4 Proof collapsed (lowest priority)</div>'
        : `<pre class="v36-bottom-code-pre">${escapeHtml(leanText)}</pre>${steMeaningText ? `<div style="margin-top:4px;padding:4px 6px;background:#EEF2FF;border-radius:4px;font-size:0.64rem;color:#1E3A8A;"><strong>Plain English Meaning:</strong> ${escapeHtml(steMeaningText)}</div>` : ''}`}
    </div>`;
}

const _aiDebriefingCache = new Map();
let _debriefReqSeq = 0;
let _debriefAbortCtrl = null;
let _debriefInFlightKey = '';

function _buildDebriefCacheKey(activeRoom, focusNode) {
  const pid = state.active_project_id || 'Auto_Pitcher';
  const rid = activeRoom ? activeRoom.room_id : 'none';
  const nid = focusNode ? focusNode.id : 'none';
  const nIds = focusNode && typeof getOneHopNeighbors === 'function'
    ? getOneHopNeighbors(focusNode).map(n => n.id).sort().join(',')
    : '';
  const lc = focusNode?.logic_contract || {};
  const sig = [
    focusNode?.conflict_reason || '',
    (lc.unbound_ifs || []).join(','),
    (lc.if_inputs || []).join(','),
    (lc.then_outputs || []).join(','),
    focusNode?.lean_check?.status || '',
    String(focusNode?.story_meaning?.plain_meaning || focusNode?.ai_explanation || '').slice(0, 80),
    nIds
  ].join('|');
  return `${pid}::${rid}::${nid}::${sig}`;
}

function _describeBriefingNeighbors(focusNode) {
  if (!focusNode || typeof getOneHopNeighbors !== 'function') return [];
  const oneHop = getOneHopNeighbors(focusNode);
  const lc = focusNode.logic_contract || {};
  const outFeedMap = new Map();
  ((lc.link_edges) || []).forEach(e => {
    if (e && e.to_id) outFeedMap.set(e.to_id, e.matched_token || '');
  });
  const inputsFrom = new Set(focusNode.topology?.inputs_from || focusNode.connectors?.used_by || []);
  const outputsTo = new Set(focusNode.topology?.outputs_to || focusNode.connectors?.uses || focusNode.ai_layer?.edges || []);

  return oneHop.slice(0, 4).map(nb => {
    const nbTitle = sanitizeRoomDisplayText(humanizeSymbolName(nb.human_layer?.summary || nb.id));
    const nbMeaning = sanitizeRoomDisplayText(
      nb.story_meaning?.plain_meaning || nb.logic_contract?.do_action || nb.ai_explanation || nb.human_layer?.raw_notes || ''
    ).slice(0, 120);
    const inFeed = ((nb.logic_contract?.link_edges) || []).find(e => e && e.to_id === focusNode.id);
    let relation = 'connected to';
    if (inFeed && inFeed.matched_token) relation = `feeds "${inFeed.matched_token}" into this card`;
    else if (outFeedMap.has(nb.id) && outFeedMap.get(nb.id)) relation = `receives "${outFeedMap.get(nb.id)}" from this card`;
    else if (inputsFrom.has(nb.id) && !outputsTo.has(nb.id)) relation = 'provides context or input to this card';
    else if (outputsTo.has(nb.id)) relation = 'receives output or next step from this card';
    return { id: nb.id, title: nbTitle, room: nb.ai_layer?.room_cluster || 'General', relation, meaning: nbMeaning };
  });
}

function buildStartupAiBriefing(activeRoom, focusNode, projNodes = null) {
  const roomName = sanitizeRoomDisplayText(activeRoom ? activeRoom.goal_title : (focusNode?.ai_layer?.room_cluster || 'Project')) || 'Project';
  const focusName = sanitizeRoomDisplayText(focusNode ? humanizeSymbolName(focusNode.human_layer?.summary || focusNode.id) : roomName);
  const stats = activeRoom?.room_urgency_stats || {};
  const urg = Number(stats.urgency_score ?? stats.max_urgency ?? focusNode?.urgency ?? 2);
  const steFmt = (txt) => (typeof formatSte100Text === 'function' ? formatSte100Text(txt) : String(txt || ''));

  const roomGoalDesc = sanitizeRoomDisplayText(
    activeRoom?.resolution_artifact?.plain_english_summary ||
    activeRoom?.resolution_artifact?.ai_logic ||
    ((activeRoom?.goal_contract?.then_outputs || []).length ? `delivers ${activeRoom.goal_contract.then_outputs.slice(0, 2).join(', ')}` : '')
  ).slice(0, 120);
  const cardJob = sanitizeRoomDisplayText(
    focusNode?.story_meaning?.plain_meaning ||
    focusNode?.logic_contract?.do_action ||
    focusNode?.ai_explanation ||
    focusNode?.human_layer?.raw_notes ||
    ''
  ).slice(0, 180);

  const goal_and_role = focusNode
    ? `Goal for "${roomName}"${roomGoalDesc ? ` (${roomGoalDesc})` : ''}. "${focusName}" ${cardJob ? `handles: ${cardJob}` : 'is one step inside this goal.'}`
    : `Goal for "${roomName}"${roomGoalDesc ? `: ${roomGoalDesc}` : ''}. Pick any card in this room to inspect its role.`;

  const neighborDetails = _describeBriefingNeighbors(focusNode);
  const how_it_connects = !focusNode
    ? 'Select a card to see how it connects to neighboring ideas.'
    : (neighborDetails.length === 0
      ? 'This card is not connected to any other step yet — tell Penny what starts it or what it leads into.'
      : neighborDetails.slice(0, 3).map(nb =>
          `• ${nb.title} (${nb.relation})${nb.meaning ? `: ${nb.meaning}` : ''}`
        ).join('\n'));

  const unboundIfs = Array.isArray(focusNode?.logic_contract?.unbound_ifs) ? focusNode.logic_contract.unbound_ifs : [];
  const rawQ = (focusNode?.question && !isAutoPlaceholderQuestion(focusNode.question)) ? focusNode.question : '';
  let logic_check = 'No broken logic or missing prerequisites detected on this card yet.';
  let next_thought = focusNode
    ? `Everything looks consistent so far — ask a question below or open Card Details if you want to refine "${focusName}".`
    : 'Pick a card or tell Penny what you want to work on next.';

  if (focusNode?.conflict_reason) {
    logic_check = `Rule conflict: ${sanitizeRoomDisplayText(focusNode.conflict_reason)}`;
    next_thought = 'Decide which of the two conflicting rules should apply and tell Penny below.';
  } else if (unboundIfs.length > 0) {
    logic_check = `Missing prerequisite(s): nothing produces "${unboundIfs.slice(0, 3).join(', ')}" yet.`;
    next_thought = `Tell Penny where "${unboundIfs[0]}" comes from so the path to "${roomName}" connects.`;
  } else if (focusNode?.lean_check?.status === 'FAILED') {
    const err = focusNode.lean_check.errors?.[0] || 'Formal logic check failed';
    logic_check = `Logic check failed: ${sanitizeRoomDisplayText(err)}.`;
    next_thought = `Ask Penny to walk through why this rule failed and what needs to change.`;
  } else if (rawQ) {
    logic_check = `Open question: ${sanitizeRoomDisplayText(rawQ)}`;
    next_thought = 'Reply below with your decision so Penny can update this card.';
  } else if (neighborDetails.length === 0 && focusNode) {
    logic_check = 'No contradictions, though this card has no upstream or downstream links yet.';
    next_thought = `Describe what feeds into "${focusName}" or what it produces next.`;
  }

  const cacheKey = _buildDebriefCacheKey(activeRoom, focusNode);
  const cached = _aiDebriefingCache.get(cacheKey);
  if (cached) {
    return {
      headline: `${roomName} · ${focusName}`,
      urgency: urg,
      source: 'ai',
      cacheKey,
      goal_and_role: steFmt(cached.goal_and_role || goal_and_role),
      how_it_connects: steFmt(cached.how_it_connects || how_it_connects),
      logic_check: steFmt(cached.logic_check || logic_check),
      next_thought: steFmt(cached.next_thought || next_thought)
    };
  }

  return {
    headline: `${roomName} · ${focusName}`,
    urgency: urg,
    source: 'baseline',
    cacheKey,
    goal_and_role: steFmt(goal_and_role),
    how_it_connects: steFmt(how_it_connects),
    logic_check: steFmt(logic_check),
    next_thought: steFmt(next_thought)
  };
}

async function hydrateAiDebriefingForFocus(activeRoom = null, focusNode = null, projNodes = null, opts = {}) {
  const sticky = typeof getStickyFocusRoomAndNode === 'function' ? getStickyFocusRoomAndNode() : { room: null, node: null };
  const inspected = typeof getInspectedRoomAndNode === 'function' ? getInspectedRoomAndNode() : { room: null, node: null };
  const useInspected = state.room_screen_lens === 'inspected' && (inspected.room || inspected.node);
  const rm = activeRoom || (useInspected ? (inspected.room || sticky.room) : sticky.room) || (typeof getActiveFocusRoom === 'function' ? getActiveFocusRoom() : null);
  const node = focusNode || (useInspected ? (inspected.node || sticky.node) : sticky.node) || (typeof getActiveFocusNode === 'function' ? getActiveFocusNode() : null);
  if (!node) return null;

  const cacheKey = _buildDebriefCacheKey(rm, node);
  if (!opts.force && _aiDebriefingCache.has(cacheKey)) {
    return _aiDebriefingCache.get(cacheKey);
  }
  if (!opts.force && _debriefInFlightKey === cacheKey) {
    return null;
  }

  const apiKey = opts.offline ? '' : (typeof getEffectiveGeminiKey === 'function' ? getEffectiveGeminiKey() : '');
  if (!apiKey || typeof fetch !== 'function') return null;

  const reqId = ++_debriefReqSeq;
  if (_debriefAbortCtrl) {
    try { _debriefAbortCtrl.abort(); } catch (_) {}
  }
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  _debriefAbortCtrl = ctrl;
  _debriefInFlightKey = cacheKey;

  const badgeEl = typeof document !== 'undefined' ? document.getElementById('v36_debrief_status_badge') : null;
  if (badgeEl) badgeEl.textContent = '⏳ Updating briefing...';

  const roomName = sanitizeRoomDisplayText(rm ? rm.goal_title : (node.ai_layer?.room_cluster || 'Project'));
  const focusTitle = sanitizeRoomDisplayText(humanizeSymbolName(node.human_layer?.summary || node.id));
  const neighbors = _describeBriefingNeighbors(node);
  const lc = node.logic_contract || {};
  const prompt = `Write a clear, natural plain-English debriefing for a user looking at one card in their knowledge graph.
STRICT RULES:
- Use zero dev/internal jargon (never say span_3d, P-bridge, Lean status, provisional, middle window, or drag near a card).
- Never push or tell the user to click Approve.
- AGENCY RULE: YOU (Penny) own all graph/system operations (linking nodes, mapping downstream nodes, assigning rooms, querying goals, setting constraints). NEVER instruct the human to perform graph mechanics (never say "Start by linking...", "map downstream execution nodes", or "assign this to a room"). Ask ONLY the plain-English domain question/decision YOU need so YOU can wire the graph for them.
- Explain what the connected neighbors actually MEAN and how they connect in plain human terms.
- If there is a real logic gap, missing IF prerequisite, or contradiction, name it clearly; otherwise honestly say no broken logic was found.

Room Goal: "${roomName}"
Focus Card: "${focusTitle}"
Card Details: ${String(node.story_meaning?.plain_meaning || node.ai_explanation || node.human_layer?.raw_notes || '').slice(0, 360)}
Logic Contract: IF=${JSON.stringify(lc.if_inputs || [])} | DO=${String(lc.do_action || '').slice(0, 140)} | THEN=${JSON.stringify(lc.then_outputs || [])} | Missing IFs=${JSON.stringify(lc.unbound_ifs || [])}
Contradiction: ${node.conflict_reason || 'None'}
Connected Neighbors (meaning & link): ${JSON.stringify(neighbors)}

Return strict JSON only:
{"goal_and_role":"1-2 sentences on the Room goal and what this card does","how_it_connects":"1-2 sentences explaining what the connected neighbors mean and how they connect to this card (or note it is unconnected)","logic_check":"1 sentence naming any real missing prerequisite or contradiction, or stating none found","next_thought":"1 helpful, non-pushy question or next thought to explore"}`;

  try {
    const resp = await fetch(getGeminiEndpoint('fast'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-goog-api-key': apiKey },
      signal: ctrl ? ctrl.signal : undefined,
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.25, responseMimeType: 'application/json' }
      })
    });
    if (reqId !== _debriefReqSeq) return null;
    if (!resp.ok) {
      if (_debriefInFlightKey === cacheKey) _debriefInFlightKey = '';
      if (_debriefAbortCtrl === ctrl) _debriefAbortCtrl = null;
      if (badgeEl) badgeEl.textContent = '';
      return null;
    }
    const data = await resp.json();
    if (reqId !== _debriefReqSeq) return null;
    const parsed = JSON.parse(data.candidates?.[0]?.content?.parts?.[0]?.text || '{}');
    const cleanBriefing = {
      goal_and_role: formatSte100Text(String(parsed.goal_and_role || '').trim()),
      how_it_connects: formatSte100Text(String(parsed.how_it_connects || '').trim()),
      logic_check: formatSte100Text(String(parsed.logic_check || '').trim()),
      next_thought: formatSte100Text(String(parsed.next_thought || '').trim())
    };
    if (cleanBriefing.goal_and_role || cleanBriefing.how_it_connects) {
      _aiDebriefingCache.set(cacheKey, cleanBriefing);
    }
    if (_debriefInFlightKey === cacheKey) _debriefInFlightKey = '';
    if (_debriefAbortCtrl === ctrl) _debriefAbortCtrl = null;
    if (typeof renderV36BottomRightCapture === 'function') {
      renderV36BottomRightCapture({ skipAutoHydrate: true });
    }
    return cleanBriefing;
  } catch (err) {
    if (reqId !== _debriefReqSeq || (err && err.name === 'AbortError')) return null;
    if (_debriefInFlightKey === cacheKey) _debriefInFlightKey = '';
    if (_debriefAbortCtrl === ctrl) _debriefAbortCtrl = null;
    if (badgeEl) badgeEl.textContent = '';
    return null;
  }
}

function renderV36BottomRightCapture(opts = {}) {
  const scopeEl = document.getElementById('v36_capture_scope_label');
  const bodyEl = document.getElementById('v36_capture_chat_body');
  const msgsEl = document.getElementById('v36_capture_chat_messages');
  const btnEl = document.getElementById('btn_toggle_capture_chat');
  if (!scopeEl || !bodyEl || !msgsEl) return;
  const sticky = typeof getStickyFocusRoomAndNode === 'function' ? getStickyFocusRoomAndNode() : { room: null, node: null };
  const inspected = typeof getInspectedRoomAndNode === 'function' ? getInspectedRoomAndNode() : { room: null, node: null };
  const useInspected = state.room_screen_lens === 'inspected' && (inspected.room || inspected.node);
  const activeRoom = (useInspected ? (inspected.room || sticky.room) : sticky.room) || (typeof getActiveFocusRoom === 'function' ? getActiveFocusRoom() : null);
  const focusNode = (useInspected ? (inspected.node || sticky.node) : sticky.node) || (typeof getActiveFocusNode === 'function' ? getActiveFocusNode() : null);
  const projNodes = typeof getProjectNodes === 'function' ? getProjectNodes() : [];

  const briefing = buildStartupAiBriefing(activeRoom, focusNode, projNodes);
  scopeEl.textContent = `🎯 ${briefing.headline} (⚡${briefing.urgency}/10)`;
  bodyEl.classList.remove('collapsed');
  if (btnEl) btnEl.textContent = '▾';

  const statusTag = briefing.source === 'ai'
    ? '✨ Live AI'
    : (_debriefInFlightKey === briefing.cacheKey ? '⏳ Updating briefing...' : '');

  const briefingHtml = `
    <div class="ai-briefing-card">
      <div class="ai-briefing-hdr">
        <span style="display:inline-flex;align-items:center;gap:6px;">
          <svg class="gemini-sparkle-svg" width="15" height="15" viewBox="0 0 24 24" aria-hidden="true">
            <path fill="#4285F4" d="M12 2C12.5 7.4 16.6 11.5 22 12C16.6 12.5 12.5 16.6 12 22C11.5 16.6 7.4 12.5 2 12C7.4 11.5 11.5 7.4 12 2Z"/>
          </svg>
          <strong>Penny Startup Briefing</strong>
          <span id="v36_debrief_status_badge" style="font-size:0.6rem;color:#0B57D0;font-weight:600;">${escapeHtml(statusTag)}</span>
        </span>
        <span class="tag" style="font-size:0.6rem;background:${briefing.urgency >= 7 ? '#FEE2E2' : '#E9EEF6'};color:${briefing.urgency >= 7 ? '#991B1B' : '#0B57D0'};">⚡${briefing.urgency}/10</span>
      </div>
      <div class="ai-briefing-row"><strong>🎯 Goal &amp; This Card:</strong> ${escapeHtml(briefing.goal_and_role)}</div>
      <div class="ai-briefing-row" style="white-space:pre-line;"><strong>🔗 How It Connects:</strong> ${escapeHtml(briefing.how_it_connects)}</div>
      <div class="ai-briefing-row"><strong>🧩 Logic Check:</strong> ${escapeHtml(briefing.logic_check)}</div>
      <div class="ai-briefing-row"><strong>💬 Next Thought:</strong> ${escapeHtml(briefing.next_thought)}</div>
      <div class="gemini-briefing-chips">
        <button type="button" class="gemini-chip-btn" onclick="setMobileActivePillar('body')">📄 Open Card Details</button>
        ${focusNode ? `<button type="button" class="gemini-chip-btn" onclick="skipUrgentNode('${focusNode.id}')">⏭️ Next Issue</button>` : ''}
        ${focusNode ? `<button type="button" class="gemini-chip-btn" onclick="hydrateAiDebriefingForFocus(null, null, null, { force: true })">✨ Refresh Briefing</button>` : ''}
      </div>
    </div>`;

  const rawHistory = Array.isArray(focusNode?.chat_history)
    ? focusNode.chat_history
    : (Array.isArray(state.zone_global_chat) ? state.zone_global_chat : []);
  const startIdx = Math.max(0, rawHistory.length - 20);
  const history = rawHistory
    .slice(startIdx)
    .map((m, offset) => ({ m, absIdx: startIdx + offset }))
    .filter(({ m }) => m && !/Connector flag on .*should it stay linked or split\?|Open Goal Room to inspect room-scoped urgency/i.test(m.text || ''));
  const historyHtml = history.map(({ m, absIdx }) => {
    if (m.role === 'user') {
      const cleanUserText = sanitizeChatDisplayText(m.text || '');
      return `<div class="gemini-msg-row user"><div class="chat-msg user gemini-user-bubble">${escapeHtml(cleanUserText)}</div></div>`;
    }
    const formattedAiHtml = renderFormattedChatHtml(m.text || '');
    return `
      <div class="gemini-msg-row ai">
        <div class="gemini-ai-avatar" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 24 24">
            <path fill="#4285F4" d="M12 2C12.5 7.4 16.6 11.5 22 12C16.6 12.5 12.5 16.6 12 22C11.5 16.6 7.4 12.5 2 12C7.4 11.5 11.5 7.4 12 2Z"/>
          </svg>
        </div>
        <div class="gemini-ai-col">
          <div class="chat-msg ai gemini-ai-prose">${formattedAiHtml}</div>
          <div class="gemini-msg-actions">
            <button type="button" class="gemini-msg-action-btn" onclick="copyGeminiChatText(${absIdx}, this)" title="Copy response">📋 Copy</button>
          </div>
        </div>
      </div>`;
  }).join('');

  const isProcessing = Boolean(state.chat_processing && state.chat_processing.active);
  const processingLabel = (state.chat_processing && state.chat_processing.label) || 'Penny is thinking...';
  const thinkingHtml = isProcessing ? `
    <div class="gemini-msg-row ai gemini-thinking-row" role="status" aria-live="polite">
      <div class="gemini-ai-avatar thinking" aria-hidden="true">
        <svg width="16" height="16" viewBox="0 0 24 24">
          <path fill="url(#geminiSparkGrad)" d="M12 2C12.5 7.4 16.6 11.5 22 12C16.6 12.5 12.5 16.6 12 22C11.5 16.6 7.4 12.5 2 12C7.4 11.5 11.5 7.4 12 2Z"/>
        </svg>
      </div>
      <div class="gemini-ai-col">
        <div class="gemini-thinking-label">${escapeHtml(processingLabel)}</div>
        <div class="gemini-shimmer-line" style="width: 85%;"></div>
        <div class="gemini-shimmer-line" style="width: 68%;"></div>
        <div class="gemini-shimmer-line" style="width: 46%;"></div>
      </div>
    </div>` : '';

  msgsEl.innerHTML = briefingHtml + historyHtml + thinkingHtml;
  if (history.length || isProcessing) {
    msgsEl.scrollTop = msgsEl.scrollHeight;
  }

  if (
    !opts.skipAutoHydrate &&
    briefing.source !== 'ai' &&
    focusNode &&
    _debriefInFlightKey !== briefing.cacheKey &&
    typeof getEffectiveGeminiKey === 'function' &&
    getEffectiveGeminiKey()
  ) {
    setTimeout(() => {
      hydrateAiDebriefingForFocus(activeRoom, focusNode, projNodes);
    }, 0);
  }
}

function renderV36Wireframe() {
  const projNodes = typeof getProjectNodes === 'function' ? getProjectNodes() : [];
  const goalRooms = (state.goal_rooms || []).filter(r => !r.project_id || r.project_id === state.active_project_id);
  const sticky = getStickyFocusRoomAndNode(projNodes, goalRooms);
  const inspected = getInspectedRoomAndNode(projNodes, goalRooms);
  const useInspected = state.room_screen_lens === 'inspected' && (inspected.room || inspected.node);
  const displayRoom = useInspected ? (inspected.room || sticky.room) : sticky.room;
  const displayNode = useInspected ? (inspected.node || sticky.node) : sticky.node;

  renderV36ScreenFlipBar(sticky.room, sticky.node, inspected.room, inspected.node);
  renderV36SidebarFocusAnchor(sticky.room, sticky.node);
  renderV36SidebarGraphTree(projNodes, goalRooms, displayRoom);
  renderV36SidebarEmotionRollup(displayRoom, projNodes);
  renderV36CenterRoomBubble(displayRoom, projNodes, goalRooms, displayNode);
  renderV36RoomInternalFlow(displayRoom, projNodes);
  renderV36BottomLeanYamlPanels(displayRoom, displayNode);
  renderV36BottomRightCapture();
}

const V36_WINDOW_LAYOUT_KEY = 'exocortex_window_layout_v1';
let _v36TopZIndex = 70;
let _v36WindowsInitialized = false;

function _loadWindowLayoutMap() {
  try {
    const raw = localStorage.getItem(V36_WINDOW_LAYOUT_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return (parsed && typeof parsed === 'object') ? parsed : {};
  } catch (_) {
    return {};
  }
}

function _saveWindowLayoutMap(map) {
  try {
    localStorage.setItem(V36_WINDOW_LAYOUT_KEY, JSON.stringify(map || {}));
  } catch (_) {}
}

function _applyFloatingWindowRect(el, rect) {
  if (!el || !rect) return;
  el.classList.add('v36-floating-window');
  const maxL = Math.max(8, (window.innerWidth || 1200) - 180);
  const maxT = Math.max(8, (window.innerHeight || 800) - 100);
  const left = Math.max(8, Math.min(maxL, Number(rect.left) || 20));
  const top = Math.max(8, Math.min(maxT, Number(rect.top) || 60));
  el.style.left = `${Math.round(left)}px`;
  el.style.top = `${Math.round(top)}px`;
  el.style.right = 'auto';
  el.style.bottom = 'auto';
  if (rect.width) el.style.width = `${Math.max(240, Math.round(Number(rect.width)))}px`;
  if (rect.height) el.style.height = `${Math.max(140, Math.round(Number(rect.height)))}px`;
  el.style.zIndex = String(++_v36TopZIndex);
}

function dockMovableWindow(winId) {
  const el = document.getElementById(winId);
  if (el) {
    el.classList.remove('v36-floating-window');
    el.style.left = '';
    el.style.top = '';
    el.style.right = '';
    el.style.bottom = '';
    el.style.width = '';
    el.style.height = '';
    el.style.zIndex = '';
  }
  const map = _loadWindowLayoutMap();
  if (map.windows && map.windows[winId]) {
    delete map.windows[winId];
    _saveWindowLayoutMap(map);
  }
}

function resetWorkspaceWindowLayout() {
  ['v36_left_sidebar_rail', 'v36_room_bubble', 'v36_room_flow_stage', 'zone_ai_chat'].forEach(dockMovableWindow);
  const shell = document.getElementById('v36_wireframe_shell');
  if (shell) shell.style.removeProperty('--v36-rail-width');
  try { localStorage.removeItem(V36_WINDOW_LAYOUT_KEY); } catch (_) {}
}

const V37_THREE_WIN_LAYOUT_KEY = 'exocortex_3win_layout_v1';

function _loadThreeWinLayout() {
  try {
    const raw = localStorage.getItem(V37_THREE_WIN_LAYOUT_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return (parsed && typeof parsed === 'object') ? parsed : {};
  } catch (_) { return {}; }
}

function _saveThreeWinLayout(map) {
  try { localStorage.setItem(V37_THREE_WIN_LAYOUT_KEY, JSON.stringify(map || {})); } catch (_) {}
}

function initMovableWorkspaceWindows() {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  const mainEl = document.getElementById('main_container');
  const threeWin = _loadThreeWinLayout();
  if (mainEl) {
    if (threeWin.leftWidth) mainEl.style.setProperty('--win-left-width', `${Math.max(190, Math.min(440, Number(threeWin.leftWidth)))}px`);
    if (threeWin.rightWidth) mainEl.style.setProperty('--win-right-width', `${Math.max(270, Math.min(540, Number(threeWin.rightWidth)))}px`);
  }
  if (_v36WindowsInitialized) return;
  _v36WindowsInitialized = true;

  let activeDrag = null;
  document.addEventListener('pointerdown', (e) => {
    const resizer = e.target.closest ? e.target.closest('.win-resizer') : null;
    if (!resizer || !mainEl) return;
    e.preventDefault();
    resizer.classList.add('dragging');
    const side = resizer.getAttribute('data-resizer') === 'right' ? 'right' : 'left';
    const paneEl = document.getElementById(side === 'left' ? 'win_folders' : 'win_ai_chat');
    activeDrag = {
      side,
      resizer,
      startX: e.clientX,
      startW: paneEl ? paneEl.getBoundingClientRect().width : (side === 'left' ? 270 : 360)
    };
  });

  window.addEventListener('pointermove', (e) => {
    if (!activeDrag || !mainEl) return;
    const dx = e.clientX - activeDrag.startX;
    if (activeDrag.side === 'left') {
      const nextW = Math.max(190, Math.min(440, activeDrag.startW + dx));
      mainEl.style.setProperty('--win-left-width', `${Math.round(nextW)}px`);
    } else {
      const nextW = Math.max(270, Math.min(540, activeDrag.startW - dx));
      mainEl.style.setProperty('--win-right-width', `${Math.round(nextW)}px`);
    }
  });

  window.addEventListener('pointerup', () => {
    if (!activeDrag) return;
    activeDrag.resizer.classList.remove('dragging');
    const paneEl = document.getElementById(activeDrag.side === 'left' ? 'win_folders' : 'win_ai_chat');
    if (paneEl) {
      const cur = _loadThreeWinLayout();
      if (activeDrag.side === 'left') cur.leftWidth = Math.round(paneEl.getBoundingClientRect().width);
      else cur.rightWidth = Math.round(paneEl.getBoundingClientRect().width);
      _saveThreeWinLayout(cur);
    }
    activeDrag = null;
  });
}



// ============================================================================
// === V3.6 SETTLED ARCHITECTURE (DEC 6-8) ===
// ASD-STE100 + Boundary Rule, span_3d Constraint Inheritance, Multi-Anchor,
// Non-Destructive Garbage Collector, INCUP Behaviors, Human-Approved P-Bridges,
// Inline Highlight-to-Explain, and Mobile Pillar/Rail Switcher.
// ============================================================================

function ensureV36SettledNodeFields(node) {
  if (!node || typeof node !== 'object') return;
  const validTargets = ['formal_spec', 'code', 'report', 'creative'];
  if (!validTargets.includes(node.output_target)) {
    node.output_target = (node.node_type === 'code_unit' || node.type === 'function') ? 'code' : 'formal_spec';
  }
  const validAnchors = ['top', 'body', 'bottom'];
  if (!Array.isArray(node.placement_anchors) || !node.placement_anchors.length) {
    node.placement_anchors = ['body'];
  } else {
    const cleaned = Array.from(new Set(node.placement_anchors.map(a => String(a || '').toLowerCase()).filter(a => validAnchors.includes(a))));
    node.placement_anchors = cleaned.length ? cleaned : ['body'];
  }
  if (typeof node.is_constraint_rule !== 'boolean') {
    node.is_constraint_rule = Boolean(node.story_kind === 'rule' || node.type === 'rule');
  }
  if (!Array.isArray(node.constraint_override_targets)) {
    node.constraint_override_targets = [];
  }
  if (!['active', 'quarantined'].includes(node.gc_status)) {
    node.gc_status = 'active';
  }
  if (typeof node.gc_reason !== 'string') {
    node.gc_reason = '';
  }
  if (!Array.isArray(node.p_bridges)) {
    node.p_bridges = [];
  }
  if (!node.logic_contract || typeof node.logic_contract !== 'object') {
    node.logic_contract = {
      if_inputs: [],
      do_action: '',
      then_outputs: [],
      unbound_ifs: [],
      dead_end_outputs: [],
      link_edges: [],
      provisional: true
    };
  } else {
    if (!Array.isArray(node.logic_contract.if_inputs)) node.logic_contract.if_inputs = [];
    if (typeof node.logic_contract.do_action !== 'string') node.logic_contract.do_action = '';
    if (!Array.isArray(node.logic_contract.then_outputs)) node.logic_contract.then_outputs = [];
    if (!Array.isArray(node.logic_contract.unbound_ifs)) node.logic_contract.unbound_ifs = [];
    if (!Array.isArray(node.logic_contract.dead_end_outputs)) node.logic_contract.dead_end_outputs = [];
    if (!Array.isArray(node.logic_contract.link_edges)) node.logic_contract.link_edges = [];
    if (typeof node.logic_contract.provisional !== 'boolean') node.logic_contract.provisional = true;
  }
}

function isSteTargetAllowed(node, layerName = 'derived') {
  if (layerName === 'raw_immutable') return false;
  if (node && (node.output_target === 'creative' || node.persona_target === true)) return false;
  return true;
}

const STE100_REPLACEMENTS = [
  [/\butilize\b/gi, 'use'],
  [/\butilizing\b/gi, 'using'],
  [/\butilization\b/gi, 'use'],
  [/\bin order to\b/gi, 'to'],
  [/\bprior to\b/gi, 'before'],
  [/\bsubsequently\b/gi, 'then'],
  [/\bfacilitate\b/gi, 'help'],
  [/\bcommence\b/gi, 'start'],
  [/\bterminate\b/gi, 'stop'],
  [/\btermination\b/gi, 'stop'],
  [/\bapproximately\b/gi, 'about'],
  [/\bmodification\b/gi, 'change'],
  [/\bmodifications\b/gi, 'changes'],
  [/\bfunctionality\b/gi, 'feature'],
  [/\bverify that\b/gi, 'check that'],
  [/\bensure that\b/gi, 'make sure'],
  [/\bimplement\b/gi, 'build'],
  [/\bimplementation\b/gi, 'build']
];

function formatSte100Text(text, opts = {}) {
  const raw = String(text || '');
  if (!raw.trim()) return '';
  if (opts.layerName === 'raw_immutable' || opts.skipSte === true) return raw;
  // Preserve inline code spans inside backticks untouched
  const codeSpans = [];
  let working = raw.replace(/`[^`]+`/g, (m) => {
    const idx = codeSpans.push(m) - 1;
    return `__STE_CODE_${idx}__`;
  });
  STE100_REPLACEMENTS.forEach(([re, rep]) => {
    working = working.replace(re, (match) => {
      if (match[0] === match[0].toUpperCase() && match[0] !== match[0].toLowerCase()) {
        return rep.charAt(0).toUpperCase() + rep.slice(1);
      }
      return rep;
    });
  });
  working = working.replace(/\s{2,}/g, ' ').trim();
  return working.replace(/__STE_CODE_(\d+)__/g, (_, i) => codeSpans[Number(i)] || '');
}

function getSte100PromptDirective(node) {
  if (!isSteTargetAllowed(node, 'derived')) return '';
  return 'ASD-STE100 RULE: Write derived YAML summaries, Lean docstrings, Emotion explanations, and remediation steps in Simplified Technical English (short active sentences, one idea per sentence, plain approved verbs). NEVER modify raw_immutable text.';
}

function spansOverlap3D(spanA, spanB) {
  if (!Array.isArray(spanA) || !Array.isArray(spanB) || spanA.length !== 3 || spanB.length !== 3) return false;
  for (let axis = 0; axis < 3; axis++) {
    const a = spanA[axis];
    const b = spanB[axis];
    if (!Array.isArray(a) || !Array.isArray(b) || a.length < 2 || b.length < 2) return false;
    const aMin = Math.min(Number(a[0]), Number(a[1]));
    const aMax = Math.max(Number(a[0]), Number(a[1]));
    const bMin = Math.min(Number(b[0]), Number(b[1]));
    const bMax = Math.max(Number(b[0]), Number(b[1]));
    if (aMax < bMin || bMax < aMin) return false;
  }
  return true;
}

function resolveInheritedConstraintsForNode(node, projNodes = null) {
  if (!node) return [];
  const list = Array.isArray(projNodes) ? projNodes : (typeof getProjectNodes === 'function' ? getProjectNodes() : []);
  const results = [];
  list.forEach(cand => {
    if (!cand || cand.id === node.id) return;
    if (cand.gc_status === 'quarantined') return;
    const isConstraint = cand.is_constraint_rule || cand.story_kind === 'rule' || cand.type === 'rule';
    if (!isConstraint) return;
    const overrides = Array.isArray(cand.constraint_override_targets) ? cand.constraint_override_targets : [];
    const viaOverride = overrides.includes(node.id);
    const viaSpan = spansOverlap3D(cand.span_3d, node.span_3d);
    if (viaOverride || viaSpan) {
      const rawSummary = cand.human_layer?.summary || cand.title || cand.id;
      const summary = typeof formatSte100Text === 'function' ? formatSte100Text(rawSummary) : rawSummary;
      results.push({
        id: cand.id,
        title: humanizeSymbolName(rawSummary),
        summary,
        via: viaOverride ? 'override' : 'span_3d'
      });
    }
  });
  return results;
}

function evaluateGarbageCollector(projNodes = null) {
  const list = Array.isArray(projNodes) ? projNodes : (typeof getProjectNodes === 'function' ? getProjectNodes() : []);
  const seenSignatures = new Map();
  const candidates = [];
  list.forEach(n => {
    if (!n || n.gc_status === 'quarantined') return;
    const raw = String(n.human_layer?.raw_notes || n.human_notes || '').trim();
    const title = String(n.human_layer?.summary || n.title || '').trim();
    if (!raw && title.length < 4) {
      candidates.push({ nodeId: n.id, reason: 'Empty note with minimal title' });
      return;
    }
    if (/^(test|asdf|todo|placeholder|lol|n\/a)$/i.test(raw || title)) {
      candidates.push({ nodeId: n.id, reason: 'Placeholder or low-signal capture' });
      return;
    }
    const sig = `${(n.ai_layer?.room_cluster || '').toLowerCase()}::${raw.toLowerCase().replace(/\W+/g, ' ').trim()}`;
    if (raw.length > 0 && seenSignatures.has(sig)) {
      candidates.push({ nodeId: n.id, reason: `Duplicate of node ${seenSignatures.get(sig)}` });
    } else if (raw.length > 0) {
      seenSignatures.set(sig, n.id);
    }
  });
  return candidates;
}

function toggleNodeQuarantine(nodeId, reason = '') {
  const node = (state.nodes || []).find(n => n.id === nodeId);
  if (!node) return null;
  ensureV36SettledNodeFields(node);
  if (node.gc_status === 'quarantined') {
    node.gc_status = 'active';
    node.gc_reason = '';
  } else {
    node.gc_status = 'quarantined';
    node.gc_reason = reason || 'Flagged by non-destructive Garbage Collector';
  }
  touchNodeSyncMeta(node, 'human_node_inspector');
  syncState();
  renderAll();
  return node.gc_status;
}

function toggleCompilerQuarantined(checked) {
  state.compiler_include_quarantined = Boolean(checked);
  if (typeof openProjectCompilerModal === 'function') openProjectCompilerModal();
}

function setNodePlacementAnchors(nodeId, anchorsCsv) {
  const node = (state.nodes || []).find(n => n.id === nodeId);
  if (!node) return null;
  const valid = new Set(['top', 'body', 'bottom']);
  const parsed = String(anchorsCsv || 'body')
    .split(',')
    .map(s => s.trim().toLowerCase())
    .filter(s => valid.has(s));
  node.placement_anchors = parsed.length ? Array.from(new Set(parsed)) : ['body'];
  touchNodeSyncMeta(node, 'human_node_inspector');
  syncState();
  renderAll();
  return node.placement_anchors;
}

function setNodeOutputTarget(nodeId, target) {
  const node = (state.nodes || []).find(n => n.id === nodeId);
  if (!node) return null;
  const valid = ['formal_spec', 'code', 'report', 'creative'];
  node.output_target = valid.includes(target) ? target : 'formal_spec';
  touchNodeSyncMeta(node, 'human_node_inspector');
  syncState();
  renderAll();
  return node.output_target;
}

function generateNodeOutputExplicit(nodeId) {
  const node = (state.nodes || []).find(n => n.id === nodeId);
  if (!node) return '';
  const stub = synthesizeAutoCodeStubForNode(node, node.ai_layer?.room_cluster || '', { explicit: true });
  touchNodeSyncMeta(node, 'human_node_inspector');
  syncState();
  renderAll();
  return stub;
}

function computeIncupBehaviorState(activeRoom, focusNode, projNodes = null) {
  const list = Array.isArray(projNodes) ? projNodes : (typeof getProjectNodes === 'function' ? getProjectNodes() : []);
  const interest = focusNode
    ? humanizeSymbolName(focusNode.human_layer?.summary || focusNode.id).slice(0, 22)
    : (activeRoom ? activeRoom.goal_title.slice(0, 22) : 'None');
  const openQuestions = list.filter(n => !n.archived && n.gc_status !== 'quarantined' && (n.question || n.cognitive?.active_question)).length;
  const novelty = (state.staging_nodes || []).length + openQuestions;
  const challenge = focusNode?.question
    ? String(focusNode.question).slice(0, 26)
    : (activeRoom && activeRoom.status !== 'APPROVED_COMMITTED' ? 'Approve Room' : 'Ready');
  const stats = activeRoom?.room_urgency_stats || {};
  const urgency = Number(stats.urgency_score ?? stats.max_urgency ?? focusNode?.urgency ?? 1);
  const approvedBridges = list.reduce((acc, n) => acc + (Array.isArray(n.p_bridges) ? n.p_bridges.length : 0), 0);
  const pendingBridges = (state.pending_p_bridges || []).filter(b => b.status === 'pending').length;
  const passion = pendingBridges ? `${approvedBridges}+${pendingBridges}` : String(approvedBridges);
  return { interest, novelty, challenge, urgency, passion };
}

function proposePBridge(sourceNodeId, targetNodeId, rationale = '') {
  const src = (state.nodes || []).find(n => n.id === sourceNodeId);
  const dst = (state.nodes || []).find(n => n.id === targetNodeId);
  if (!src || !dst || src.id === dst.id) return null;
  if (!Array.isArray(state.pending_p_bridges)) state.pending_p_bridges = [];
  const dup = state.pending_p_bridges.find(b => b.status === 'pending' && b.sourceNodeId === src.id && b.targetNodeId === dst.id);
  if (dup) return dup;
  const bridge = {
    id: `pbridge-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    sourceNodeId: src.id,
    targetNodeId: dst.id,
    sourceTitle: humanizeSymbolName(src.human_layer?.summary || src.id),
    targetTitle: humanizeSymbolName(dst.human_layer?.summary || dst.id),
    sourceRoom: src.ai_layer?.room_cluster || 'Room',
    targetRoom: dst.ai_layer?.room_cluster || 'Project',
    rationale: String(rationale || 'Connect Room idea back to main Project target').trim(),
    status: 'pending',
    created_at: new Date().toISOString()
  };
  state.pending_p_bridges.push(bridge);
  syncState();
  renderAll();
  return bridge;
}

function openQuickPBridgePrompt(sourceNodeId) {
  const list = typeof getProjectNodes === 'function' ? getProjectNodes() : (state.nodes || []);
  const src = list.find(n => n.id === sourceNodeId);
  if (!src) return;
  const candidates = list.filter(n => n.id !== src.id && n.gc_status !== 'quarantined');
  if (!candidates.length) return;
  const diffRoomTarget = candidates.find(n => (n.ai_layer?.room_cluster || '') !== (src.ai_layer?.room_cluster || '')) || candidates[0];
  proposePBridge(
    src.id,
    diffRoomTarget.id,
    `P-Bridge from "${src.ai_layer?.room_cluster || 'Room'}" to "${diffRoomTarget.ai_layer?.room_cluster || 'Project'}" (requires human approval).`
  );
}

function approvePBridge(bridgeId) {
  const list = state.pending_p_bridges || [];
  const idx = list.findIndex(b => b.id === bridgeId);
  if (idx < 0) return null;
  const bridge = list[idx];
  bridge.status = 'approved';
  bridge.approved_at = new Date().toISOString();
  const src = (state.nodes || []).find(n => n.id === bridge.sourceNodeId);
  const dst = (state.nodes || []).find(n => n.id === bridge.targetNodeId);
  if (src && dst) {
    ensureV32NodeFields(src);
    ensureV32NodeFields(dst);
    if (!src.ai_layer.edges.includes(dst.id)) src.ai_layer.edges.push(dst.id);
    if (!dst.ai_layer.edges.includes(src.id)) dst.ai_layer.edges.push(src.id);
    if (!src.topology.outputs_to.includes(dst.id)) src.topology.outputs_to.push(dst.id);
    if (!dst.topology.inputs_from.includes(src.id)) dst.topology.inputs_from.push(src.id);
    src.p_bridges.push({
      bridge_id: bridge.id,
      target_node_id: dst.id,
      target_room: bridge.targetRoom,
      rationale: bridge.rationale,
      approved_at: bridge.approved_at
    });
    touchNodeSyncMeta(src, 'human_zone_input');
  }
  list.splice(idx, 1);
  if (typeof recordAiWebEvent === 'function') {
    recordAiWebEvent('p_bridge_approved', bridge.sourceNodeId, `Approved P-Bridge: ${bridge.sourceTitle} -> ${bridge.targetTitle}`);
  }
  syncState();
  renderAll();
  return bridge;
}

function declinePBridge(bridgeId) {
  const list = state.pending_p_bridges || [];
  const idx = list.findIndex(b => b.id === bridgeId);
  if (idx < 0) return null;
  const bridge = list.splice(idx, 1)[0];
  bridge.status = 'debating';
  if (!Array.isArray(state.declined_debate_queue)) state.declined_debate_queue = [];
  state.declined_debate_queue.push({
    id: bridge.id,
    kind: 'p_bridge',
    title: `${bridge.sourceTitle} ⇄ ${bridge.targetTitle}`,
    room_cluster: `${bridge.sourceRoom} -> ${bridge.targetRoom}`,
    bridge,
    declined_at: new Date().toISOString()
  });
  const focusNode = typeof getActiveFocusNode === 'function' ? getActiveFocusNode() : null;
  if (typeof getActiveZoneChatThread === 'function') {
    const thread = getActiveZoneChatThread(focusNode);
    thread.push({
      role: 'ai',
      text: `💬 Declined P-Bridge "${bridge.sourceTitle} ⇄ ${bridge.targetTitle}" — kept open in the Zone to debate or rewire.`,
      pseudocode: '',
      staged_fix: ''
    });
  }
  syncState();
  renderAll();
  return bridge;
}

function reStageDeclinedItem(id) {
  const queue = state.declined_debate_queue || [];
  const idx = queue.findIndex(d => d.id === id);
  if (idx < 0) return;
  const item = queue.splice(idx, 1)[0];
  if (item.kind === 'p_bridge' && item.bridge) {
    item.bridge.status = 'pending';
    if (!Array.isArray(state.pending_p_bridges)) state.pending_p_bridges = [];
    state.pending_p_bridges.push(item.bridge);
  } else if (item.node) {
    if (!Array.isArray(state.staging_nodes)) state.staging_nodes = [];
    state.staging_nodes.push(item.node);
  }
  syncState();
  renderAll();
}

function dismissDeclinedDebateItem(id) {
  const queue = state.declined_debate_queue || [];
  const idx = queue.findIndex(d => d.id === id);
  if (idx < 0) return;
  queue.splice(idx, 1);
  syncState();
  renderAll();
}

const ZONE_EXPLAIN_GLOSSARY = {
  span_3d: {
    definition: 'A 3D boundary box [x, y, z] that lets rules cover nearby cards automatically.',
    example: 'Think of a Wi-Fi router range: any device inside the range gets the signal.',
    project_relevance: 'Constraint rules inherit onto overlapping Exocortex nodes without hardcoding.'
  },
  lean: {
    definition: 'A formal math checker that tests whether project rules conflict.',
    example: 'Like a spellchecker, but for logic rules instead of spelling.',
    project_relevance: 'Checks each Exocortex node invariant before the final build.'
  },
  incup: {
    definition: 'Five behavior cues (Interest, Novelty, Challenge, Urgency, Passion) that guide focus.',
    example: 'Like dashboard warning lights showing what needs attention and why.',
    project_relevance: 'Steers Penny focus and Room-to-Project bridges without nag timers.'
  },
  raw_immutable: {
    definition: 'Your exact original note saved permanently without edits.',
    example: 'Like an original paper receipt locked in a safe.',
    project_relevance: 'Keeps your original thought safe while derived summaries stay clean.'
  },
  'p-bridge': {
    definition: 'A proposed link connecting an idea in one Room back to the main Project.',
    example: 'Like a footbridge between two side rooms that opens only when you approve it.',
    project_relevance: 'Prevents AI hallucinations by requiring human approval before wiring.'
  },
  yaml: {
    definition: 'A clean key-value summary of a node settings, anchors, and constraints.',
    example: 'Like a nutrition label listing simple facts on one card.',
    project_relevance: 'Separates node spec settings from Lean proofs and output code.'
  }
};

const FOCUS_CHAT_READ_TOOLS = new Set([
  'getGraphStructure',
  'getGoalHierarchy',
  'findGoals',
  'searchGraphNodes',
  'findRelatedOrConflictingNodes',
  'getUrgentQueue',
  'getNeighborhoodContext',
  'getInteractionMemory'
]);

function _compactToolResultForPrompt(toolName, res) {
  if (res === null || res === undefined) return res;
  const trimItem = (item) => {
    if (!item || typeof item !== 'object') return item;
    return {
      id: item.id,
      title: String(item.title || item.summary || item.human_layer?.summary || item.goal_title || item.id || '').slice(0, 120),
      room_cluster: String(item.room_cluster || item.ai_layer?.room_cluster || '').slice(0, 80) || undefined,
      is_goal: item.is_goal ? true : undefined,
      kind: item.kind || undefined,
      goal_ref: item.goal_ref ? String(item.goal_ref).slice(0, 80) : undefined,
      edges: Array.isArray(item.edges || item.ai_layer?.edges)
        ? (item.edges || item.ai_layer.edges).slice(0, 6)
        : undefined
    };
  };
  let compact = res;
  if (toolName === 'getGraphStructure' && res && res.rooms && !Array.isArray(res.rooms) && typeof res.rooms === 'object') {
    const rooms = Object.keys(res.rooms).slice(0, 8).map(room => {
      const list = Array.isArray(res.rooms[room]) ? res.rooms[room] : [];
      return {
        room: String(room).slice(0, 80),
        count: list.length,
        sample_nodes: list.slice(0, 5).map(trimItem)
      };
    });
    compact = { project_id: res.project_id, scope: res.scope, node_count: res.node_count, rooms };
  } else if (Array.isArray(res)) {
    compact = res.slice(0, 10).map(trimItem);
  } else if (typeof res === 'object') {
    const out = {};
    Object.keys(res).forEach(k => {
      const v = res[k];
      if (Array.isArray(v) && ['related', 'conflicting', 'children', 'neighbors', 'goals', 'nodes', 'rooms'].includes(k)) {
        out[k] = v.slice(0, 10).map(trimItem);
      } else if (typeof v === 'string') {
        out[k] = v.slice(0, 120);
      } else if (v === null || typeof v === 'number' || typeof v === 'boolean') {
        out[k] = v;
      } else if (k === 'target' && v && typeof v === 'object') {
        out.target = trimItem(v);
      }
    });
    compact = out;
  }
  try {
    const serialized = JSON.stringify(compact);
    if (serialized && serialized.length > 1200) {
      return `${serialized.slice(0, 1180)}...`;
    }
  } catch (_) {}
  return compact;
}

function _shouldContinueAgentToolLoop(parsed, roundExec, roundIndex, maxRounds = 3, hadFreshCalls = false) {
  if (roundIndex >= maxRounds || !hadFreshCalls) return false;
  const calls = Array.isArray(roundExec?.executed_tool_calls) ? roundExec.executed_tool_calls : [];
  if (!calls.length) return false;
  if (calls.some(c => FOCUS_CHAT_READ_TOOLS.has(String(c?.tool || '')))) return true;
  if (calls.some(c => !c?.ok || c?.status === 'noop' || c?.status === 'error')) return true;
  if (parsed && parsed.continue_loop === true) return true;
  return false;
}

function _formatExecutedToolsSummary(executedCalls = []) {
  const list = Array.isArray(executedCalls) ? executedCalls.filter(c => c && c.ok) : [];
  if (!list.length) return '';
  const lines = [];
  const seenLines = new Set();
  const pushUnique = (line) => {
    if (!line || seenLines.has(line)) return;
    seenLines.add(line);
    lines.push(line);
  };
  const resolveNodeLabel = (id) => {
    if (!id) return '';
    const hit = (state.nodes || []).find(n => n && n.id === id);
    return humanizeSymbolName(hit?.human_layer?.summary || hit?.title || id);
  };

  list.forEach(call => {
    const fn = String(call.tool || '');
    const res = call.result;
    if (['findGoals', 'getGoalHierarchy', 'searchGraphNodes', 'getUrgentQueue'].includes(fn)) {
      const arr = Array.isArray(res)
        ? res
        : (res && Array.isArray(res.goals) ? res.goals : (res && Array.isArray(res.nodes) ? res.nodes : []));
      const titles = arr.slice(0, 4).map(item =>
        humanizeSymbolName(item?.summary || item?.human_layer?.summary || item?.goal_title || item?.title || item?.id || '')
      ).filter(Boolean);
      pushUnique(titles.length
        ? `🔎 Found in your graph: ${titles.join(', ')}`
        : '🔎 Checked your graph: no matching goals or cards found yet.');
    } else if (fn === 'getGraphStructure') {
      let roomNames = [];
      if (Array.isArray(res?.rooms)) {
        roomNames = res.rooms.slice(0, 4).map(r => r?.goal_title || r?.room || r).filter(Boolean);
      } else if (res?.rooms && typeof res.rooms === 'object') {
        roomNames = Object.keys(res.rooms).slice(0, 4).filter(Boolean);
      } else if (Array.isArray(res?.goal_rooms)) {
        roomNames = res.goal_rooms.slice(0, 4).map(r => r?.goal_title || r?.room || r).filter(Boolean);
      }
      if (roomNames.length) pushUnique(`🔎 Rooms in project: ${roomNames.join(', ')}`);
    } else if (call.mutated) {
      if (fn === 'relateToGoal') {
        const goalLabel = humanizeSymbolName(res?.goal_ref || res?.room_cluster || res?.parent_goal_id || 'Target Room');
        pushUnique(`✅ Anchored to goal/room: "${goalLabel}"`);
      } else if (fn === 'linkNodes') {
        const fromTitle = resolveNodeLabel(res?.from || call.targetNodeId || 'focus card');
        const toTitle = resolveNodeLabel(res?.to || '');
        pushUnique(`✅ Wired link: "${fromTitle}" -> "${toTitle || 'target card'}"`);
      } else if (fn === 'createConnectedNode') {
        const createdTitle = humanizeSymbolName(res?.summary || res?.id || 'New Card');
        pushUnique(`✅ Created & linked card: "${createdTitle}"`);
      } else {
        const targetName = res && res.summary ? humanizeSymbolName(res.summary) : (call.targetNodeId || 'focus card');
        pushUnique(`✅ Done: ran ${fn} on "${targetName}".`);
      }
    }
  });
  return lines.join('\n');
}

function explainHighlightedTermOffline(term, context = {}) {
  const cleanTerm = String(term || '').trim();
  const key = cleanTerm.toLowerCase().replace(/\s+/g, '_');
  const focusNode = context.focusNode || (typeof getActiveFocusNode === 'function' ? getActiveFocusNode() : null);
  const activeRoom = context.activeRoom || (typeof getActiveFocusRoom === 'function' ? getActiveFocusRoom() : null);
  const projectName = state.active_project_id || 'Active Project';
  const focusTitle = focusNode ? humanizeSymbolName(focusNode.human_layer?.summary || focusNode.id) : (activeRoom?.goal_title || projectName);
  const contextSnippet = String(context.contextParagraph || '').trim().slice(0, 140);

  const hit = ZONE_EXPLAIN_GLOSSARY[key] || ZONE_EXPLAIN_GLOSSARY[cleanTerm.toLowerCase()];
  if (hit) {
    return {
      term: cleanTerm,
      meaning: formatSte100Text(`${hit.definition} ${hit.project_relevance} (Focus: "${focusTitle}").`)
    };
  }
  const matchingNode = (typeof getProjectNodes === 'function' ? getProjectNodes() : []).find(n =>
    String(n.human_layer?.summary || '').toLowerCase().includes(cleanTerm.toLowerCase()) ||
    String(n.human_layer?.raw_notes || '').toLowerCase().includes(cleanTerm.toLowerCase())
  );
  const baseMeaning = matchingNode
    ? `"${cleanTerm}" refers to "${humanizeSymbolName(matchingNode.human_layer?.summary || matchingNode.id)}" in ${projectName}.`
    : (contextSnippet
      ? `In this note, "${cleanTerm}" refers to a specific rule, part, or concept used within "${focusTitle}".`
      : `"${cleanTerm}" names a rule, step, or concept inside "${focusTitle}" (${projectName}).`);
  return {
    term: cleanTerm,
    meaning: formatSte100Text(baseMeaning)
  };
}

let _explainerReqSeq = 0;
let _explainerAbortCtrl = null;
let _explainerSelectionTimer = null;
let _explainerAutoHideTimer = null;
let _explainerActiveTerm = '';
const _explainerCache = new Map();
let _explainerSession = { term: '', contextParagraph: '', subThread: [] };

function _hideExplainTriggerButton() {
  if (_explainerAutoHideTimer) {
    clearTimeout(_explainerAutoHideTimer);
    _explainerAutoHideTimer = null;
  }
  const btn = typeof document !== 'undefined' ? document.getElementById('zone_explain_trigger_btn') : null;
  if (btn) btn.style.display = 'none';
}

function closeZoneInlineExplainer() {
  ++_explainerReqSeq;
  _explainerActiveTerm = '';
  if (_explainerAbortCtrl) {
    try { _explainerAbortCtrl.abort(); } catch (_) {}
    _explainerAbortCtrl = null;
  }
  if (_explainerSelectionTimer) {
    clearTimeout(_explainerSelectionTimer);
    _explainerSelectionTimer = null;
  }
  _hideExplainTriggerButton();
  const pop = typeof document !== 'undefined' ? document.getElementById('zone_inline_explainer_popover') : null;
  if (pop) pop.style.display = 'none';
}

function _renderZoneExplainerPopover(sessionOrData, isLoading = false) {
  const pop = typeof document !== 'undefined' ? document.getElementById('zone_inline_explainer_popover') : null;
  if (!pop) return;
  const term = String(sessionOrData?.term || _explainerSession.term || '').trim();
  const subThread = Array.isArray(sessionOrData?.subThread)
    ? sessionOrData.subThread
    : (sessionOrData?.meaning ? [{ role: 'ai', text: sessionOrData.meaning }] : []);

  pop.style.display = 'flex';
  const threadHtml = (isLoading && !subThread.length)
    ? `<div class="zone-explainer-submsg">⏳ Asking what "${escapeHtml(term)}" means in this context...</div>`
    : subThread.map(msg => {
        const cls = msg.role === 'user' ? 'zone-explainer-submsg user' : 'zone-explainer-submsg';
        return `<div class="${cls}">${escapeHtml(msg.text || '')}</div>`;
      }).join('') + (isLoading ? `<div class="zone-explainer-submsg">⏳ Thinking...</div>` : '');

  pop.innerHTML = `
    <div class="zone-explainer-hdr">
      <strong>💡 "${escapeHtml(term)}" in context</strong>
      <button type="button" class="secondary" onclick="closeZoneInlineExplainer()" style="padding:1px 6px;font-size:0.65rem;">✕</button>
    </div>
    <div class="zone-explainer-subthread">${threadHtml}</div>
    <form class="zone-explainer-followup-form" onsubmit="askExplainerFollowUp(event)">
      <input type="text" id="zone_explainer_followup_input" placeholder="Ask a follow-up about this..." autocomplete="off" />
      <button type="submit">Ask</button>
    </form>
    <div style="font-size:0.6rem;color:var(--text-muted);">${isLoading ? '⏳ Checking with Gemini...' : 'Highlight any word above + press Explain Me · 0 nodes spawned'}</div>`;
}

async function explainHighlightedTerm(term, contextOrRect = null) {
  const clean = String(term || '').trim().slice(0, 80);
  if (!clean) return null;
  if (_explainerSelectionTimer) {
    clearTimeout(_explainerSelectionTimer);
    _explainerSelectionTimer = null;
  }
  _hideExplainTriggerButton();

  const contextParagraph = (contextOrRect && typeof contextOrRect === 'object' && typeof contextOrRect.contextParagraph === 'string')
    ? contextOrRect.contextParagraph.trim().slice(0, 600)
    : (_lastExplainerSelection?.contextParagraph || '');

  if (_explainerAbortCtrl && _explainerActiveTerm.toLowerCase() === clean.toLowerCase()) {
    return null;
  }

  const reqId = ++_explainerReqSeq;
  if (_explainerAbortCtrl) {
    try { _explainerAbortCtrl.abort(); } catch (_) {}
    _explainerAbortCtrl = null;
  }
  _explainerActiveTerm = clean;

  const ctxHash = typeof sha256Sync === 'function' ? sha256Sync(contextParagraph).slice(0, 8) : String(contextParagraph.length);
  const cacheKey = `${state.active_project_id || 'Exocortex'}::${clean.toLowerCase()}::${ctxHash}`;
  if (_explainerCache.has(cacheKey)) {
    const cached = _explainerCache.get(cacheKey);
    _explainerActiveTerm = '';
    _explainerSession = {
      term: clean,
      contextParagraph,
      subThread: [{ role: 'ai', text: cached.meaning }]
    };
    _renderZoneExplainerPopover(_explainerSession, false);
    return cached;
  }

  const offline = explainHighlightedTermOffline(clean, { contextParagraph });
  const apiKey = typeof getEffectiveGeminiKey === 'function' ? getEffectiveGeminiKey() : '';
  if (!apiKey || typeof fetch !== 'function') {
    _explainerActiveTerm = '';
    _explainerSession = {
      term: clean,
      contextParagraph,
      subThread: [{ role: 'ai', text: offline.meaning }]
    };
    _renderZoneExplainerPopover(_explainerSession, false);
    return offline;
  }

  _explainerSession = { term: clean, contextParagraph, subThread: [] };
  _renderZoneExplainerPopover(_explainerSession, true);

  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  _explainerAbortCtrl = ctrl;

  try {
    const focusNode = typeof getActiveFocusNode === 'function' ? getActiveFocusNode() : null;
    const focusSummary = focusNode ? humanizeSymbolName(focusNode.human_layer?.summary || focusNode.id) : (state.active_project_id || 'Exocortex');
    const prompt = `What does "${clean}" mean within the context of this paragraph?
Paragraph: ${JSON.stringify(contextParagraph || focusSummary)}
Active Project: "${state.active_project_id || 'Exocortex'}"
Active Focus: "${focusSummary}"
Explain it directly in 2-3 clear plain-English sentences (Simplified Technical English) showing both its meaning and how it relates to that paragraph. Never emit canned 3-part templates.
Return strict JSON only: {"meaning":"..."}`;
    const resp = await fetch(getGeminiEndpoint('fast'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-goog-api-key': apiKey },
      signal: ctrl ? ctrl.signal : undefined,
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.2, responseMimeType: 'application/json' }
      })
    });
    if (reqId !== _explainerReqSeq) return null;
    if (!resp.ok) {
      if (_explainerAbortCtrl === ctrl) _explainerAbortCtrl = null;
      _explainerActiveTerm = '';
      _explainerSession = { term: clean, contextParagraph, subThread: [{ role: 'ai', text: offline.meaning }] };
      _renderZoneExplainerPopover(_explainerSession, false);
      return offline;
    }
    const data = await resp.json();
    if (reqId !== _explainerReqSeq) return null;
    const parsed = JSON.parse(data.candidates?.[0]?.content?.parts?.[0]?.text || '{}');
    const meaning = formatSte100Text(parsed.meaning || parsed.definition || offline.meaning);
    const refined = { term: clean, meaning };
    _explainerCache.set(cacheKey, refined);
    if (_explainerAbortCtrl === ctrl) _explainerAbortCtrl = null;
    _explainerActiveTerm = '';
    _explainerSession = { term: clean, contextParagraph, subThread: [{ role: 'ai', text: meaning }] };
    _renderZoneExplainerPopover(_explainerSession, false);
    return refined;
  } catch (err) {
    if (reqId !== _explainerReqSeq || (err && err.name === 'AbortError')) return null;
    if (_explainerAbortCtrl === ctrl) _explainerAbortCtrl = null;
    _explainerActiveTerm = '';
    _explainerSession = { term: clean, contextParagraph, subThread: [{ role: 'ai', text: offline.meaning }] };
    _renderZoneExplainerPopover(_explainerSession, false);
    return offline;
  }
}

async function askExplainerFollowUp(e = null) {
  if (e && e.preventDefault) e.preventDefault();
  const input = typeof document !== 'undefined' ? document.getElementById('zone_explainer_followup_input') : null;
  const q = String((input ? input.value : (e && e.question)) || '').trim();
  if (!q || !_explainerSession.term) return null;
  if (input) input.value = '';

  const reqId = ++_explainerReqSeq;
  if (_explainerAbortCtrl) {
    try { _explainerAbortCtrl.abort(); } catch (_) {}
  }
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  _explainerAbortCtrl = ctrl;

  _explainerSession.subThread.push({ role: 'user', text: q });
  _renderZoneExplainerPopover(_explainerSession, true);

  const apiKey = typeof getEffectiveGeminiKey === 'function' ? getEffectiveGeminiKey() : '';
  if (!apiKey || typeof fetch !== 'function') {
    const fallback = `Regarding "${_explainerSession.term}": connect Gemini to answer follow-up questions in detail.`;
    _explainerSession.subThread.push({ role: 'ai', text: fallback });
    _renderZoneExplainerPopover(_explainerSession, false);
    return fallback;
  }

  try {
    const prompt = `Answer the user's follow-up sub-question cleanly in plain English (2-3 sentences max).
Highlighted Term: "${_explainerSession.term}"
Source Paragraph: ${JSON.stringify(_explainerSession.contextParagraph || '')}
Sub-thread so far: ${JSON.stringify(_explainerSession.subThread.slice(-6))}
User follow-up: "${q}"
Return strict JSON only: {"answer":"..."}`;
    const resp = await fetch(getGeminiEndpoint('fast'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-goog-api-key': apiKey },
      signal: ctrl ? ctrl.signal : undefined,
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.25, responseMimeType: 'application/json' }
      })
    });
    if (reqId !== _explainerReqSeq) return null;
    if (!resp.ok) {
      if (_explainerAbortCtrl === ctrl) _explainerAbortCtrl = null;
      _explainerSession.subThread.push({ role: 'ai', text: `Could not reach Gemini (HTTP ${resp.status}).` });
      _renderZoneExplainerPopover(_explainerSession, false);
      return null;
    }
    const data = await resp.json();
    if (reqId !== _explainerReqSeq) return null;
    const parsed = JSON.parse(data.candidates?.[0]?.content?.parts?.[0]?.text || '{}');
    const answer = formatSte100Text(String(parsed.answer || parsed.meaning || 'No follow-up answer returned.').trim());
    if (_explainerAbortCtrl === ctrl) _explainerAbortCtrl = null;
    _explainerSession.subThread.push({ role: 'ai', text: answer });
    _renderZoneExplainerPopover(_explainerSession, false);
    return answer;
  } catch (err) {
    if (reqId !== _explainerReqSeq || (err && err.name === 'AbortError')) return null;
    if (_explainerAbortCtrl === ctrl) _explainerAbortCtrl = null;
    _explainerSession.subThread.push({ role: 'ai', text: `Offline: ${err.message}` });
    _renderZoneExplainerPopover(_explainerSession, false);
    return null;
  }
}

let _zoneExplainerInitialized = false;
let _lastExplainerSelection = { text: '', contextParagraph: '', rect: null };

function computeExplainTriggerPosition(rect, viewport = null) {
  const vv = typeof window !== 'undefined' ? window.visualViewport : null;
  const vw = Number(viewport?.width ?? vv?.width ?? (typeof window !== 'undefined' ? window.innerWidth : 390)) || 390;
  const vh = Number(viewport?.height ?? vv?.height ?? (typeof window !== 'undefined' ? window.innerHeight : 844)) || 844;
  const offsetLeft = Number(viewport?.offsetLeft ?? vv?.offsetLeft ?? 0) || 0;
  const offsetTop = Number(viewport?.offsetTop ?? vv?.offsetTop ?? 0) || 0;
  const btnW = Number(viewport?.btnWidth) || 136;
  const btnH = Number(viewport?.btnHeight) || 34;
  const margin = 10;

  const rawLeft = Math.round(rect.left + (rect.width / 2) - (btnW / 2));
  const maxLeft = Math.max(offsetLeft + margin, offsetLeft + vw - btnW - margin);
  const left = Math.max(offsetLeft + margin, Math.min(maxLeft, rawLeft));

  let top;
  if (rect.bottom + 26 <= offsetTop + vh - btnH - 58) {
    top = Math.round(rect.bottom + 26);
  } else if (rect.bottom + 10 <= offsetTop + vh - btnH - margin) {
    top = Math.round(rect.bottom + 10);
  } else {
    top = Math.max(offsetTop + margin, Math.round(rect.top - btnH - 56));
  }
  const maxTop = Math.max(offsetTop + margin, offsetTop + vh - btnH - margin);
  top = Math.max(offsetTop + margin, Math.min(maxTop, top));
  return { left, top };
}

function initZoneHighlightExplainer() {
  if (_zoneExplainerInitialized || typeof document === 'undefined') return;
  _zoneExplainerInitialized = true;

  const isInsideExplainScope = (target) => Boolean(
    target && target.closest && target.closest('#win_ai_chat, #win_body, #win_folders, #left_panel, #v36_center_room_canvas, #emotion_panel, #zone_inline_explainer_popover')
  );

  const extractContextParagraph = (anchorEl) => {
    if (!anchorEl || !anchorEl.closest) return '';
    const block = anchorEl.closest('.zone-explainer-submsg, .zone-explainer-section, .chat-msg, .ai-briefing-row, .now-purpose-box, .now-detail-card, p, li, div');
    return String(block ? (block.textContent || '') : '').replace(/\s+/g, ' ').trim().slice(0, 600);
  };

  const showTriggerForSelection = (e = null) => {
    if (e && e.target && e.target.closest && e.target.closest('#zone_explain_trigger_btn, .zone-explainer-followup-form')) {
      return;
    }
    const sel = typeof window !== 'undefined' && window.getSelection ? window.getSelection() : null;
    if (!sel || sel.isCollapsed) {
      _hideExplainTriggerButton();
      return;
    }
    const text = String(sel.toString() || '').trim();
    if (!text || text.length > 80) {
      _hideExplainTriggerButton();
      return;
    }
    const anchorEl = sel.anchorNode?.nodeType === 3 ? sel.anchorNode.parentElement : sel.anchorNode;
    if (!isInsideExplainScope(anchorEl)) return;
    const range = sel.rangeCount ? sel.getRangeAt(0) : null;
    const rects = range && typeof range.getClientRects === 'function'
      ? Array.from(range.getClientRects()).filter(r => r && (r.width || r.height))
      : [];
    const rect = rects.length ? rects[rects.length - 1] : (range ? range.getBoundingClientRect() : null);
    if (!rect || (!rect.width && !rect.height)) return;
    const contextParagraph = extractContextParagraph(anchorEl);
    _lastExplainerSelection = { text, contextParagraph, rect };
    const btn = document.getElementById('zone_explain_trigger_btn');
    if (btn) {
      btn.textContent = `💡 Explain Me`;
      btn.style.visibility = 'hidden';
      btn.style.display = 'inline-flex';
      const btnWidth = btn.offsetWidth || 136;
      const btnHeight = btn.offsetHeight || 34;
      const pos = computeExplainTriggerPosition(rect, { btnWidth, btnHeight });
      btn.style.left = `${pos.left}px`;
      btn.style.top = `${pos.top}px`;
      btn.style.visibility = 'visible';
      if (_explainerAutoHideTimer) clearTimeout(_explainerAutoHideTimer);
      _explainerAutoHideTimer = setTimeout(() => {
        _hideExplainTriggerButton();
      }, 4500);
    }
  };

  const scheduleTriggerCheck = (e = null, delayMs = 60) => {
    if (e && e.target && e.target.closest && e.target.closest('#zone_explain_trigger_btn, .zone-explainer-followup-form')) {
      return;
    }
    if (_explainerSelectionTimer) clearTimeout(_explainerSelectionTimer);
    _explainerSelectionTimer = setTimeout(() => {
      _explainerSelectionTimer = null;
      showTriggerForSelection(e);
    }, delayMs);
  };

  document.addEventListener('mouseup', (e) => scheduleTriggerCheck(e, 60));
  document.addEventListener('touchend', (e) => scheduleTriggerCheck(e, 60));
  document.addEventListener('selectionchange', () => {
    const sel = typeof window !== 'undefined' && window.getSelection ? window.getSelection() : null;
    if (!sel || sel.isCollapsed || !String(sel.toString() || '').trim()) {
      _hideExplainTriggerButton();
      return;
    }
    scheduleTriggerCheck(null, 180);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeZoneInlineExplainer();
  });
  document.addEventListener('pointerdown', (e) => {
    if (e.target && e.target.closest && e.target.closest('#zone_inline_explainer_popover, #zone_explain_trigger_btn')) return;
    closeZoneInlineExplainer();
  });
}

function triggerExplainFromFloatingButton(e = null) {
  if (e && e.stopPropagation) e.stopPropagation();
  if (_explainerSelectionTimer) {
    clearTimeout(_explainerSelectionTimer);
    _explainerSelectionTimer = null;
  }
  _hideExplainTriggerButton();
  if (_lastExplainerSelection.text) {
    explainHighlightedTerm(_lastExplainerSelection.text, {
      contextParagraph: _lastExplainerSelection.contextParagraph || ''
    });
  }
}

function setMobileActivePillar(pillar, opts = {}) {
  const aliasMap = {
    folders: 'folders',
    rail: 'folders',
    body: 'body',
    rooms: 'body',
    emotion: 'body',
    chat: 'chat',
    zone: 'chat',
    web: 'web'
  };
  const valid = ['folders', 'body', 'chat', 'web'];
  const normalized = aliasMap[String(pillar || '').toLowerCase()] || 'body';
  state.mobile_active_pillar = normalized;
  if (!opts.skipPersist) {
    try { localStorage.setItem('exocortex_mobile_pillar', normalized); } catch (_) {}
  }
  if (typeof document !== 'undefined' && document.body) {
    ['zone', 'rooms', 'rail', 'emotion', ...valid].forEach(p => document.body.classList.remove(`mobile-pillar-${p}`));
    document.body.classList.add(`mobile-pillar-${normalized}`);
    valid.forEach(p => {
      const btn = document.getElementById(`mobile_pillar_btn_${p}`);
      if (btn) btn.classList.toggle('active', p === normalized);
    });
  }
  if (!opts.skipViewSync && typeof switchExocortexView === 'function') {
    if (normalized === 'web') {
      switchExocortexView('web', { persist: false, render: !opts.skipRender });
    } else if (normalized === 'body') {
      switchExocortexView('rooms', { persist: false, render: !opts.skipRender });
    }
  }
}

// ============================================================================
// === V3.8 GEMINI-STYLE AI CHAT HELPERS ===
// ============================================================================

const GEMINI_SEND_ICON_SVG = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="12" y1="19" x2="12" y2="5"></line><polyline points="5 12 12 5 19 12"></polyline></svg>`;
const GEMINI_SPINNER_SVG = `<svg class="gemini-send-spinner" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 3a9 9 0 1 0 9 9"></path></svg>`;

function _setSendBtnBusy(sendBtn, busy) {
  const isBusy = Boolean(busy);
  if (sendBtn) {
    sendBtn.disabled = isBusy;
    sendBtn.classList.toggle('is-sending', isBusy);
    sendBtn.innerHTML = isBusy ? GEMINI_SPINNER_SVG : GEMINI_SEND_ICON_SVG;
  }
  if (typeof document !== 'undefined' && document.querySelector) {
    const pill = document.querySelector('.gemini-pill-composer');
    if (pill && pill.classList) pill.classList.toggle('is-processing', isBusy);
  }
}

function setChatProcessingState(active, label = 'Penny is thinking...') {
  state.chat_processing = {
    active: Boolean(active),
    label: active ? String(label || 'Penny is thinking...') : '',
    startedAt: active ? Date.now() : 0
  };
  const sendBtn = typeof document !== 'undefined' ? document.getElementById('btn_zone_chat_send') : null;
  _setSendBtnBusy(sendBtn, Boolean(active));
  if (typeof renderV36BottomRightCapture === 'function') {
    renderV36BottomRightCapture();
  }
}

let _geminiMenuClickBound = false;

function computeFloatingMenuPosition(anchorRect, menuSize = null, viewport = null) {
  const vv = typeof window !== 'undefined' ? window.visualViewport : null;
  const vw = Number(viewport?.width ?? vv?.width ?? (typeof window !== 'undefined' ? window.innerWidth : 390)) || 390;
  const vh = Number(viewport?.height ?? vv?.height ?? (typeof window !== 'undefined' ? window.innerHeight : 844)) || 844;
  const offsetLeft = Number(viewport?.offsetLeft ?? vv?.offsetLeft ?? 0) || 0;
  const offsetTop = Number(viewport?.offsetTop ?? vv?.offsetTop ?? 0) || 0;
  const menuW = Number(menuSize?.width) || 210;
  const menuH = Number(menuSize?.height) || 180;
  const margin = 10;
  const gap = 8;

  const rawLeft = Math.round(anchorRect.left);
  const maxLeft = Math.max(offsetLeft + margin, offsetLeft + vw - menuW - margin);
  const left = Math.max(offsetLeft + margin, Math.min(maxLeft, rawLeft));

  const topAbove = Math.round(anchorRect.top - menuH - gap);
  const rawTop = topAbove >= offsetTop + margin
    ? topAbove
    : Math.round(anchorRect.bottom + gap);
  const maxTop = Math.max(offsetTop + margin, offsetTop + vh - menuH - margin);
  const top = Math.max(offsetTop + margin, Math.min(maxTop, rawTop));
  return { left, top };
}

function positionGeminiComposerMenu() {
  if (typeof document === 'undefined') return null;
  const menu = document.getElementById('gemini_composer_menu');
  const plusBtn = document.getElementById('btn_gemini_plus_menu');
  if (!menu || !plusBtn || menu.style.display === 'none') return null;
  const anchorRect = plusBtn.getBoundingClientRect();
  const menuWidth = menu.offsetWidth || 210;
  const menuHeight = menu.offsetHeight || 180;
  const pos = computeFloatingMenuPosition(anchorRect, { width: menuWidth, height: menuHeight });
  menu.style.left = `${pos.left}px`;
  menu.style.top = `${pos.top}px`;
  menu.style.right = 'auto';
  menu.style.bottom = 'auto';
  return pos;
}

function toggleGeminiComposerMenu(force = null) {
  const menu = document.getElementById('gemini_composer_menu');
  const plusBtn = document.getElementById('btn_gemini_plus_menu');
  if (!menu) return false;
  const currentlyOpen = menu.style.display !== 'none';
  const next = typeof force === 'boolean' ? force : !currentlyOpen;
  if (next) {
    menu.style.visibility = 'hidden';
    menu.style.display = 'flex';
    positionGeminiComposerMenu();
    menu.style.visibility = 'visible';
  } else {
    menu.style.display = 'none';
  }
  if (plusBtn) plusBtn.classList.toggle('active', next);

  if (!_geminiMenuClickBound && typeof document !== 'undefined') {
    _geminiMenuClickBound = true;
    document.addEventListener('pointerdown', (e) => {
      const m = document.getElementById('gemini_composer_menu');
      if (!m || m.style.display === 'none') return;
      if (e.target.closest && e.target.closest('#gemini_composer_menu, #btn_gemini_plus_menu')) return;
      m.style.display = 'none';
      const pb = document.getElementById('btn_gemini_plus_menu');
      if (pb) pb.classList.remove('active');
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const m = document.getElementById('gemini_composer_menu');
        if (m) m.style.display = 'none';
        const pb = document.getElementById('btn_gemini_plus_menu');
        if (pb) pb.classList.remove('active');
      }
    });
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', positionGeminiComposerMenu);
      window.addEventListener('scroll', positionGeminiComposerMenu, true);
      if (window.visualViewport && typeof window.visualViewport.addEventListener === 'function') {
        window.visualViewport.addEventListener('resize', positionGeminiComposerMenu);
      }
    }
  }
  return next;
}

function toggleScratchpadFromMenu() {
  toggleGeminiComposerMenu(false);
  const drawer = document.getElementById('legacy_paste_drawer');
  if (!drawer) return;
  const isHidden = drawer.style.display === 'none';
  drawer.style.display = isHidden ? 'block' : 'none';
  drawer.open = isHidden;
  if (isHidden) {
    const rawEl = document.getElementById('raw_input');
    if (rawEl) setTimeout(() => rawEl.focus(), 20);
  }
}

function copyGeminiChatText(msgIdx, btnEl = null) {
  const sticky = typeof getStickyFocusRoomAndNode === 'function' ? getStickyFocusRoomAndNode() : { node: null };
  const inspected = typeof getInspectedRoomAndNode === 'function' ? getInspectedRoomAndNode() : { node: null };
  const useInspected = state.room_screen_lens === 'inspected' && inspected.node;
  const focusNode = (useInspected ? inspected.node : sticky.node) || (typeof getActiveFocusNode === 'function' ? getActiveFocusNode() : null);
  const hist = Array.isArray(focusNode?.chat_history)
    ? focusNode.chat_history
    : (Array.isArray(state.zone_global_chat) ? state.zone_global_chat : []);
  const msg = hist[Number(msgIdx)];
  const txt = msg ? sanitizeChatDisplayText(sanitizeAiChatText(msg.text || '')) : '';
  if (!txt) return;
  if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(txt).catch(() => {});
  }
  if (btnEl) {
    const orig = btnEl.textContent;
    btnEl.textContent = '✓ Copied';
    setTimeout(() => { btnEl.textContent = orig; }, 1400);
  }
}

// ============================================================================
// === V3.9 DYNAMIC IF->DO->THEN LINKING, SHARED VENN ROOMS & ADAPTIVE THRESHOLD ===
// ============================================================================

function _normalizeContractTerm(term) {
  return String(term || '')
    .toLowerCase()
    .replace(/^(?:external|user_trigger)\s*:\s*/i, '')
    .replace(/^(?:a|an|the)\s+/i, '')
    .replace(/[^a-z0-9_]+/g, ' ')
    .trim();
}

function _contractTermsMatch(outputTerm, inputTerm) {
  const a = _normalizeContractTerm(outputTerm);
  const b = _normalizeContractTerm(inputTerm);
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.length >= 4 && b.length >= 4 && (a.includes(b) || b.includes(a))) return true;
  const tokA = new Set(a.split(/\s+/).filter(w => w.length >= 3));
  const tokB = new Set(b.split(/\s+/).filter(w => w.length >= 3));
  if (!tokA.size || !tokB.size) return false;
  let inter = 0;
  tokA.forEach(w => { if (tokB.has(w)) inter++; });
  const union = tokA.size + tokB.size - inter;
  return union > 0 && (inter / union) >= 0.6;
}

function _splitContractList(raw) {
  return String(raw || '')
    .split(/\s*(?:,|\+|\band\b|;)\s*/i)
    .map(s => s.trim().replace(/[.]+$/, ''))
    .filter(s => s.length >= 2);
}

function extractDeterministicIfThenContract(node) {
  if (!node || typeof node !== 'object') return null;
  if (typeof ensureV36SettledNodeFields === 'function') ensureV36SettledNodeFields(node);
  const lc = node.logic_contract;
  if (lc.if_inputs.length > 0 || lc.then_outputs.length > 0) {
    return lc;
  }
  const sourceText = String(
    node.human_logic ||
    node.human_layer?.raw_notes ||
    node.contents ||
    node.human_layer?.summary ||
    ''
  ).trim();
  if (!sourceText) return lc;

  const arrowMatch = sourceText.match(/\bIF\b\s+(.+?)\s*(?:->|→)\s*\bDO\b\s+(.+?)\s*(?:->|→)\s*\bTHEN\b\s+(.+)$/i);
  if (arrowMatch) {
    lc.if_inputs = _splitContractList(arrowMatch[1]);
    lc.do_action = arrowMatch[2].trim();
    lc.then_outputs = _splitContractList(arrowMatch[3]);
    return lc;
  }

  const ifLine = sourceText.match(/(?:^|\n)\s*(?:IF|WHEN|REQUIRES|INPUTS?)\s*:\s*([^\n]+)/i);
  const doLine = sourceText.match(/(?:^|\n)\s*(?:DO|RUN|ACTION|RULE)\s*:\s*([^\n]+)/i);
  const thenLine = sourceText.match(/(?:^|\n)\s*(?:THEN|PRODUCES|OUTPUTS?|EMITS|RETURNS|GOAL)\s*:\s*([^\n]+)/i);
  if (ifLine) lc.if_inputs = _splitContractList(ifLine[1]);
  if (doLine) lc.do_action = doLine[1].trim();
  if (thenLine) lc.then_outputs = _splitContractList(thenLine[1]);

  if (!lc.if_inputs.length && !lc.then_outputs.length) {
    const inlineIfThen = sourceText.match(/^(?:if|when)\s+([^,.;\n]{3,140}?)\s*(?:,|\bthen\b)\s*(.+)$/i);
    if (inlineIfThen) {
      lc.if_inputs = _splitContractList(inlineIfThen[1]);
      lc.do_action = inlineIfThen[2].trim();
      lc.then_outputs = [synthesizeIdeaTitle(inlineIfThen[2].trim())];
    }
  }
  return lc;
}

function _makeV39RoomId(title) {
  return `room-${String(title || 'general').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'general'}`;
}

function _ensureGoalRoomForCluster(goalTitle, projectId) {
  if (!Array.isArray(state.goal_rooms)) state.goal_rooms = [];
  const cleanTitle = String(goalTitle || 'General Goal').trim() || 'General Goal';
  const rid = _makeV39RoomId(cleanTitle);
  let room = state.goal_rooms.find(r =>
    r &&
    (!r.project_id || r.project_id === projectId) &&
    (r.room_id === rid || String(r.goal_title || '').toLowerCase() === cleanTitle.toLowerCase())
  );
  if (!room) {
    room = {
      room_id: rid,
      project_id: projectId,
      goal_title: cleanTitle,
      status: 'PROVISIONAL_UNAPPROVED',
      contained_node_ids: [],
      shared_node_ids: [],
      matched_code_refs: [],
      matched_tracker_refs: [],
      in_room_logical_links: [],
      goal_contract: { if_inputs: [], then_outputs: [], unbound_ifs: [] },
      room_urgency_stats: { urgency_score: 2, max_urgency: 2, mean_urgency: 2, failed_lean_count: 0, unapproved_count: 1, unbound_if_count: 0, unbound_ifs: [] },
      resolution_artifact: { human_logic: '', ai_logic: '', lean_proof_check: { status: 'UNCHECKED', errors: [], symbols: [] }, approved_at: null }
    };
    state.goal_rooms.push(room);
  }
  return room;
}

function evaluateIfThenPathAndUrgency(projectId = state.active_project_id, opts = {}) {
  const pid = projectId || state.active_project_id || 'Auto_Pitcher';
  const projNodes = getProjectNodes(pid).filter(n =>
    n && !n.archived && !n.is_ephemeral_focus && n.gc_status !== 'quarantined' && n.node_type !== 'raw_anchor'
  );
  if (!Array.isArray(state.goal_rooms)) state.goal_rooms = [];
  if (!Array.isArray(state.web_room_edges)) state.web_room_edges = [];

  // 1. Strip previous auto-derived FEEDS edges while preserving verified/manual/contradiction/P-bridge edges
  projNodes.forEach(n => {
    ensureV32NodeFields(n);
    extractDeterministicIfThenContract(n);
    const verifiedSet = new Set([
      ...(n.human_layer?.human_verified_edges || []),
      ...(n.contradicts_ids || []),
      ...((n.p_bridges || []).map(b => b.target_node_id).filter(Boolean))
    ]);
    const prevFeedsTargets = new Set(
      (n.logic_contract.link_edges || [])
        .filter(e => e && e.edge_type === 'FEEDS' && e.to_id && !verifiedSet.has(e.to_id))
        .map(e => e.to_id)
    );
    if (prevFeedsTargets.size) {
      n.ai_layer.edges = (n.ai_layer.edges || []).filter(eid => !prevFeedsTargets.has(eid));
      n.topology.outputs_to = (n.topology.outputs_to || []).filter(eid => !prevFeedsTargets.has(eid));
      if (n.connectors && Array.isArray(n.connectors.uses)) {
        n.connectors.uses = n.connectors.uses.filter(eid => !prevFeedsTargets.has(eid));
      }
    }
    n.logic_contract.link_edges = (n.logic_contract.link_edges || []).filter(e => e && e.edge_type !== 'FEEDS');
    n.logic_contract.unbound_ifs = [];
    n.logic_contract.dead_end_outputs = [];
  });

  // Ensure every node has a primary Goal Room and membership
  projNodes.forEach(n => {
    const primaryTitle = n.ai_layer?.room_cluster || n.room_cluster || 'General Goal';
    const primaryRoom = _ensureGoalRoomForCluster(primaryTitle, pid);
    if (!primaryRoom.contained_node_ids.includes(n.id)) primaryRoom.contained_node_ids.push(n.id);
    if (!Array.isArray(n.room_memberships)) n.room_memberships = [];
    if (!n.room_memberships.some(m => m && m.room_id === primaryRoom.room_id)) {
      const role = n.is_goal ? 'goal_anchor' : (n.node_type === 'analogy' ? 'analogy_bridge' : 'member');
      n.room_memberships.unshift({
        room_id: primaryRoom.room_id,
        relevance_score: 1.0,
        role_in_room: role,
        frame_translation: `[${primaryRoom.goal_title}] ${role}: ${synthesizeIdeaTitle(n.human_layer?.summary || n.id)}`,
        layer_z: primaryRoom.layer_index ?? 0
      });
    }
  });

  // 2. Match THEN outputs -> IF inputs across project nodes
  const satisfiedInputsByNode = new Map();
  const consumedOutputsByNode = new Map();
  projNodes.forEach(n => {
    satisfiedInputsByNode.set(n.id, new Set());
    consumedOutputsByNode.set(n.id, new Set());
  });

  const feedsPairs = [];
  for (let i = 0; i < projNodes.length; i++) {
    const a = projNodes[i];
    const outs = Array.isArray(a.logic_contract.then_outputs) ? a.logic_contract.then_outputs : [];
    if (!outs.length) continue;
    for (let j = 0; j < projNodes.length; j++) {
      if (i === j) continue;
      const b = projNodes[j];
      if (isDisjointLocked(a.id, b.id)) continue;
      const ins = Array.isArray(b.logic_contract.if_inputs) ? b.logic_contract.if_inputs : [];
      if (!ins.length) continue;
      outs.forEach(outTerm => {
        ins.forEach(inTerm => {
          if (_contractTermsMatch(outTerm, inTerm)) {
            satisfiedInputsByNode.get(b.id).add(inTerm);
            consumedOutputsByNode.get(a.id).add(outTerm);
            const alreadyEdge = a.logic_contract.link_edges.some(e => e.to_id === b.id && e.edge_type === 'FEEDS' && e.matched_token === inTerm);
            if (!alreadyEdge) {
              a.logic_contract.link_edges.push({
                to_id: b.id,
                edge_type: 'FEEDS',
                matched_token: inTerm,
                provisional: Boolean(a.logic_contract.provisional || b.logic_contract.provisional)
              });
            }
            if (!a.ai_layer.edges.includes(b.id)) a.ai_layer.edges.push(b.id);
            if (!a.topology.outputs_to.includes(b.id)) a.topology.outputs_to.push(b.id);
            if (!b.topology.inputs_from.includes(a.id)) b.topology.inputs_from.push(a.id);
            if (!a.connectors) a.connectors = { uses: [], used_by: [], closeness_scores: {} };
            if (!b.connectors) b.connectors = { uses: [], used_by: [], closeness_scores: {} };
            if (!a.connectors.uses.includes(b.id)) a.connectors.uses.push(b.id);
            if (!b.connectors.used_by.includes(a.id)) b.connectors.used_by.push(a.id);
            feedsPairs.push({ from: a, to: b, token: inTerm });
          }
        });
      });
    }
  }

  // Clean orphaned inputs_from pointers where no edge remains
  projNodes.forEach(b => {
    b.topology.inputs_from = (b.topology.inputs_from || []).filter(srcId => {
      const src = projNodes.find(x => x.id === srcId);
      if (!src) return true;
      return (src.ai_layer?.edges || []).includes(b.id) || (src.topology?.outputs_to || []).includes(b.id);
    });
    if (b.connectors && Array.isArray(b.connectors.used_by)) {
      b.connectors.used_by = b.connectors.used_by.filter(srcId => {
        const src = projNodes.find(x => x.id === srcId);
        return !src || (src.ai_layer?.edges || []).includes(b.id) || (src.topology?.outputs_to || []).includes(b.id);
      });
    }
  });

  // 3. Compute unbound IFs and dead-end THEN outputs
  let unboundTotal = 0;
  projNodes.forEach(n => {
    const sat = satisfiedInputsByNode.get(n.id);
    const cons = consumedOutputsByNode.get(n.id);
    n.logic_contract.unbound_ifs = (n.logic_contract.if_inputs || []).filter(inTerm => {
      if (/^(?:external|user_trigger)\s*:/i.test(String(inTerm || ''))) return false;
      return !sat.has(inTerm);
    });
    n.logic_contract.dead_end_outputs = n.is_goal
      ? []
      : (n.logic_contract.then_outputs || []).filter(outTerm => !cons.has(outTerm));
    unboundTotal += n.logic_contract.unbound_ifs.length;
  });

  // 4. Shared Venn Node Sync & Room-to-Room GOAL_FEEDS links
  const projRooms = state.goal_rooms.filter(r => r && (!r.project_id || r.project_id === pid));
  const projRoomIds = new Set(projRooms.map(r => r.room_id));
  state.web_room_edges = state.web_room_edges.filter(e =>
    !(e && e.flow_type === 'GOAL_FEEDS' && (projRoomIds.has(e.from_room_id) || projRoomIds.has(e.to_room_id)))
  );

  let roomGoalLinks = 0;
  feedsPairs.forEach(({ from, to, token }) => {
    const roomA = _ensureGoalRoomForCluster(from.ai_layer?.room_cluster || from.room_cluster || 'General Goal', pid);
    const roomB = _ensureGoalRoomForCluster(to.ai_layer?.room_cluster || to.room_cluster || 'General Goal', pid);
    if (roomA.room_id === roomB.room_id) return;

    if (!roomB.contained_node_ids.includes(from.id)) roomB.contained_node_ids.push(from.id);
    if (!roomB.shared_node_ids.includes(from.id)) roomB.shared_node_ids.push(from.id);
    if (!roomA.shared_node_ids.includes(from.id)) roomA.shared_node_ids.push(from.id);
    from.room_frames = from.room_frames || {};
    from.room_frames[roomB.room_id] = `[${roomB.goal_title}] shared_venn_io (feeds ${token}): ${synthesizeIdeaTitle(from.human_layer?.summary || from.id)}`;
    if (!from.room_memberships.some(m => m && m.room_id === roomB.room_id)) {
      from.room_memberships.push({
        room_id: roomB.room_id,
        relevance_score: 0.9,
        role_in_room: 'shared_venn_io',
        frame_translation: from.room_frames[roomB.room_id],
        layer_z: roomB.layer_index ?? 0
      });
    }

    const existingGoalEdge = state.web_room_edges.find(e =>
      e.flow_type === 'GOAL_FEEDS' && e.from_room_id === roomA.room_id && e.to_room_id === roomB.room_id
    );
    if (existingGoalEdge) {
      if (!existingGoalEdge.shared_node_ids.includes(from.id)) existingGoalEdge.shared_node_ids.push(from.id);
    } else {
      state.web_room_edges.push({
        from_room_id: roomA.room_id,
        to_room_id: roomB.room_id,
        flow_type: 'GOAL_FEEDS',
        via_output: token,
        shared_node_ids: [from.id],
        relevance_weight: 0.9
      });
      roomGoalLinks++;
    }
  });

  // 5. Topological sort for in_room_logical_links + room goal_contract + urgency refresh
  const metrics = typeof computeGraphCyclesAndMetrics === 'function' ? computeGraphCyclesAndMetrics(projNodes).metrics : null;
  projNodes.forEach(n => computeLiveUrgency(n, metrics));

  state.goal_rooms.filter(r => r && (!r.project_id || r.project_id === pid)).forEach(rm => {
    const memberSet = new Set(rm.contained_node_ids || []);
    const members = projNodes.filter(n => memberSet.has(n.id));
    const roomFeeds = feedsPairs.filter(p => memberSet.has(p.from.id) && memberSet.has(p.to.id));

    if (roomFeeds.length > 0) {
      const inDeg = new Map();
      const adj = new Map();
      members.forEach(m => { inDeg.set(m.id, 0); adj.set(m.id, []); });
      roomFeeds.forEach(p => {
        adj.get(p.from.id).push(p.to.id);
        inDeg.set(p.to.id, (inDeg.get(p.to.id) || 0) + 1);
      });
      const q = members.filter(m => (inDeg.get(m.id) || 0) === 0).map(m => m.id);
      const topoRank = new Map();
      let rank = 0;
      while (q.length) {
        const cur = q.shift();
        topoRank.set(cur, rank++);
        (adj.get(cur) || []).forEach(nxt => {
          inDeg.set(nxt, (inDeg.get(nxt) || 0) - 1);
          if (inDeg.get(nxt) === 0) q.push(nxt);
        });
      }
      const sortedFeeds = roomFeeds.slice().sort((a, b) =>
        (topoRank.get(a.from.id) ?? 999) - (topoRank.get(b.from.id) ?? 999)
      );
      rm.in_room_logical_links = sortedFeeds.map((p, idx) => ({
        from_id: p.from.id,
        to_id: p.to.id,
        order_index: idx + 1,
        relation: 'FEEDS',
        matched_token: p.token,
        provisional: Boolean(p.from.logic_contract?.provisional || p.to.logic_contract?.provisional)
      }));
    }

    rm.goal_contract = {
      if_inputs: Array.from(new Set(members.flatMap(m => m.logic_contract?.if_inputs || []))),
      then_outputs: Array.from(new Set(members.flatMap(m => m.logic_contract?.then_outputs || []))),
      unbound_ifs: Array.from(new Set(members.flatMap(m => m.logic_contract?.unbound_ifs || [])))
    };
    computeGoalRoomUrgencyStats(rm, projNodes);
  });

  if (!opts.skipRender && typeof renderAll === 'function' && typeof document !== 'undefined') {
    try { renderAll(); } catch (_) {}
  }
  return {
    projectId: pid,
    feedsEdgesCount: feedsPairs.length,
    unboundTotal,
    roomGoalLinks
  };
}

function recheckSharedVennRoomsForNode(nodeId, projectId = state.active_project_id) {
  const node = (state.nodes || []).find(n => n && n.id === nodeId);
  if (!node) return null;
  const pid = projectId || node.project_id || state.active_project_id;
  const evalResult = evaluateIfThenPathAndUrgency(pid, { skipRender: true });
  const touchedRoomIds = Array.from(new Set([
    ...((node.room_memberships || []).map(m => m.room_id).filter(Boolean)),
    ...(state.goal_rooms || []).filter(r => (r.contained_node_ids || []).includes(node.id)).map(r => r.room_id)
  ]));
  const affectedRooms = (state.goal_rooms || []).filter(r => touchedRoomIds.includes(r.room_id));
  return {
    nodeId: node.id,
    touchedRoomIds,
    affectedRooms,
    evalResult
  };
}

function checkMinimumGraphThreshold(rawText, derivedPayload = null, existingNodes = []) {
  const clean = String(rawText || '').trim();
  if (derivedPayload && typeof derivedPayload.threshold_met === 'boolean') {
    if (derivedPayload.threshold_met === false) {
      return {
        sufficient: false,
        reason: 'Foundational IF inputs are still missing before a connected Goal path can be derived.',
        unbound_ifs: Array.isArray(derivedPayload.unbound_ifs) ? derivedPayload.unbound_ifs : []
      };
    }
    if (Array.isArray(derivedPayload.nodes) && derivedPayload.nodes.length > 0) {
      return { sufficient: true, reason: 'Connected IF -> DO -> THEN graph derived.', unbound_ifs: [] };
    }
  }
  const nodesCount = Array.isArray(derivedPayload?.nodes) ? derivedPayload.nodes.length : 0;
  const unboundCount = Array.isArray(derivedPayload?.unbound_ifs) ? derivedPayload.unbound_ifs.length : 0;
  if (nodesCount < 2 && unboundCount >= 1) {
    return {
      sufficient: false,
      reason: 'Below minimum graph threshold (<2 connected nodes with unbound IF prerequisites).',
      unbound_ifs: derivedPayload.unbound_ifs
    };
  }
  const hasExplicitLogic = /\b(?:if|when|then|produces|requires|->|→)\b/i.test(clean);
  if (!derivedPayload && clean.length < 140 && !hasExplicitLogic && (!Array.isArray(existingNodes) || existingNodes.length === 0)) {
    return {
      sufficient: false,
      reason: 'Short seed input with no explicit IF/THEN clauses.',
      unbound_ifs: []
    };
  }
  return { sufficient: true, reason: 'Threshold met.', unbound_ifs: [] };
}

async function deriveImpliedGraphWithGemini(rawText, existingNodes = [], opts = {}) {
  const apiKey = opts.offline ? '' : (opts.apiKey !== undefined ? String(opts.apiKey || '').trim() : getEffectiveGeminiKey());
  if (!apiKey || typeof fetch !== 'function') {
    return {
      ok: false,
      usedGemini: false,
      threshold_met: false,
      nodes: [],
      rooms: [],
      room_goal_links: [],
      unbound_ifs: [],
      seed_questions: [],
      offline_notice: 'Connect your Gemini API key to derive implied IF -> DO -> THEN paths and dynamic gap questions.'
    };
  }

  const seedHistory = (state.seed_intake_session && Array.isArray(state.seed_intake_session.raw_seed_history))
    ? state.seed_intake_session.raw_seed_history
    : [];
  const existingSummary = (Array.isArray(existingNodes) ? existingNodes : [])
    .filter(n => n && n.node_type !== 'raw_anchor' && !n.archived)
    .slice(0, 24)
    .map(n => ({
      id: n.id,
      title: n.human_layer?.summary || n.id,
      room: n.ai_layer?.room_cluster || n.room_cluster || 'General',
      if_inputs: n.logic_contract?.if_inputs || [],
      then_outputs: n.logic_contract?.then_outputs || []
    }));

  const prompt = `You are Penny's IF -> DO -> THEN Logical Graph Compiler.
NEVER use preset, canned, or generic checklist questions (do NOT blindly ask "Who/What/How" unless those exact inputs are genuinely unbound for this specific domain).
Analyze the user's input and any prior seed Q&A history to derive the implied Goal Rooms and atomic IF -> DO -> THEN nodes.

Rules:
1. Every node has: title (plain English STE), room_cluster (natural domain Goal Room name), shared_rooms (optional other rooms if this is a Shared Venn Node), if_inputs (required preconditions/inputs), do_action (plain English STE), then_outputs (produced outputs/postconditions), is_goal (boolean), raw_text (exact relevant excerpt without inventing fake quotes).
2. A links to B when A's then_outputs satisfy B's if_inputs.
3. Identify any foundational unbound_ifs (missing inputs, mechanisms, or rules needed so the implied path can actually reach a Goal).
4. Set threshold_met = false ONLY if the input is too sparse to connect at least 2 real IF -> DO -> THEN steps into a coherent Goal Room. When threshold_met = false, generate 1-3 sharp, domain-specific seed_questions derived strictly from the highest-leverage unbound_ifs.
5. When threshold_met = true, set seed_questions = [] and only put a node.question on a specific node if that node still has an unresolved unbound_if or contradiction (otherwise "").

Seed Q&A History: ${JSON.stringify(seedHistory)}
Existing Project Nodes: ${JSON.stringify(existingSummary)}
Latest User Input: ${JSON.stringify(String(rawText || ''))}

Return strict JSON:
{
  "threshold_met": true,
  "unbound_ifs": ["..."],
  "seed_questions": ["..."],
  "nodes": [
    {
      "title": "...",
      "room_cluster": "...",
      "shared_rooms": [],
      "is_goal": false,
      "if_inputs": ["..."],
      "do_action": "...",
      "then_outputs": ["..."],
      "raw_text": "...",
      "question": ""
    }
  ],
  "room_goal_links": [
    { "from_room": "...", "to_room": "...", "via_output": "..." }
  ]
}`;

  try {
    const resp = await fetch(getGeminiEndpoint('fast'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-goog-api-key': apiKey },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.2, responseMimeType: 'application/json' }
      })
    });
    if (!resp.ok) {
      return {
        ok: false,
        usedGemini: false,
        threshold_met: false,
        nodes: [],
        room_goal_links: [],
        unbound_ifs: [],
        seed_questions: [],
        offline_notice: `Gemini request returned HTTP ${resp.status}. Saved raw note safely; reconnect to derive implied logic.`
      };
    }
    const data = await resp.json();
    const parsed = JSON.parse(data.candidates?.[0]?.content?.parts?.[0]?.text || '{}');
    return {
      ok: true,
      usedGemini: true,
      threshold_met: Boolean(parsed.threshold_met),
      unbound_ifs: Array.isArray(parsed.unbound_ifs) ? parsed.unbound_ifs.map(String).filter(Boolean) : [],
      seed_questions: Array.isArray(parsed.seed_questions) ? parsed.seed_questions.map(String).filter(Boolean) : [],
      nodes: Array.isArray(parsed.nodes) ? parsed.nodes : [],
      room_goal_links: Array.isArray(parsed.room_goal_links) ? parsed.room_goal_links : []
    };
  } catch (err) {
    return {
      ok: false,
      usedGemini: false,
      threshold_met: false,
      nodes: [],
      room_goal_links: [],
      unbound_ifs: [],
      seed_questions: [],
      offline_notice: `Offline or unreachable (${err.message}). Saved raw note safely without guessing canned questions.`
    };
  }
}

async function ingestWithImpliedLogicPath(rawText, opts = {}) {
  const cleanText = String(rawText || '').trim();
  if (!cleanText) return { ok: false, status: 'empty', createdNodes: [] };

  const projectId = opts.projectId || state.active_project_id || 'Auto_Pitcher';
  const existingNodes = getProjectNodes(projectId);
  const focusNode = typeof getActiveFocusNode === 'function' ? getActiveFocusNode() : null;
  const thread = typeof getActiveZoneChatThread === 'function' ? getActiveZoneChatThread(focusNode) : null;

  const anchorNode = typeof persistRawAnchor === 'function'
    ? persistRawAnchor(cleanText, opts.source || 'implied_logic_ingest')
    : null;
  if (anchorNode) anchorNode.project_id = projectId;

  const priorHistory = (state.seed_intake_session && state.seed_intake_session.project_id === projectId && Array.isArray(state.seed_intake_session.raw_seed_history))
    ? state.seed_intake_session.raw_seed_history.slice()
    : [];
  const nextHistory = [...priorHistory, { ts: new Date().toISOString(), text: cleanText }];

  const derived = opts.derivedOverride
    ? opts.derivedOverride
    : await deriveImpliedGraphWithGemini(cleanText, existingNodes, opts);

  if (!derived.usedGemini && !opts.derivedOverride) {
    const fallbackRes = typeof ingestIdea === 'function'
      ? ingestIdea(cleanText, { projectId, skipRender: true, skipSync: true })
      : { nodes: [] };
    const evalRes = evaluateIfThenPathAndUrgency(projectId, { skipRender: true });
    if (Array.isArray(thread)) {
      thread.push({ role: 'user', text: cleanText, images: [], files: [] });
      thread.push({
        role: 'ai',
        text: derived.offline_notice || 'Offline: preserved raw input and checked explicit IF -> THEN contracts without guessing canned questions.',
        pseudocode: '',
        staged_fix: ''
      });
    }
    if (!opts.skipSync && typeof syncState === 'function') syncState();
    if (!opts.skipRender && typeof renderAll === 'function') renderAll();
    return { ok: true, status: 'offline_fallback', createdNodes: fallbackRes.nodes || [], evalRes };
  }

  const threshold = checkMinimumGraphThreshold(cleanText, derived, existingNodes);
  if (!threshold.sufficient) {
    const qs = Array.isArray(derived.seed_questions) ? derived.seed_questions.filter(Boolean) : [];
    state.seed_intake_session = {
      active: true,
      project_id: projectId,
      raw_seed_history: nextHistory,
      pending_questions: qs,
      unbound_ifs: Array.isArray(derived.unbound_ifs) ? derived.unbound_ifs : threshold.unbound_ifs
    };
    if (Array.isArray(thread)) {
      thread.push({ role: 'user', text: cleanText, images: [], files: [] });
      const missingText = state.seed_intake_session.unbound_ifs.length
        ? `Missing foundational IFs: ${state.seed_intake_session.unbound_ifs.join(', ')}.\n\n`
        : '';
      const qList = qs.length
        ? qs.map((q, idx) => `${idx + 1}. ${q}`).join('\n')
        : 'Give a bit more detail on the trigger inputs and expected outcome so I can derive the Goal Rooms.';
      thread.push({
        role: 'ai',
        text: `🌱 Need a little more context before spawning Goal Rooms.\n${missingText}${qList}`,
        pseudocode: '',
        staged_fix: ''
      });
    }
    if (!opts.skipSync && typeof syncState === 'function') syncState();
    if (!opts.skipRender && typeof renderAll === 'function') renderAll();
    return {
      ok: true,
      status: 'needs_threshold',
      createdNodes: [],
      seed_intake_session: state.seed_intake_session
    };
  }

  state.seed_intake_session = null;
  const combinedSourceText = nextHistory.map(h => h.text).join('\n');
  const createdNodes = [];
  (derived.nodes || []).forEach((item, idx) => {
    const nid = `implied-${Date.now().toString(36)}-${idx + 1}-${Math.random().toString(36).substring(2, 6)}`;
    const rawSeg = String(item.raw_text || combinedSourceText || cleanText);
    const roomTitle = String(item.room_cluster || 'General Goal').trim() || 'General Goal';
    const title = String(item.title || synthesizeIdeaTitle(rawSeg)).trim();
    const doAction = String(item.do_action || rawSeg).trim();
    const ifInputs = Array.isArray(item.if_inputs) ? item.if_inputs.map(String).filter(Boolean) : [];
    const thenOutputs = Array.isArray(item.then_outputs) ? item.then_outputs.map(String).filter(Boolean) : [];
    const primaryRoom = _ensureGoalRoomForCluster(roomTitle, projectId);
    const memberships = [{
      room_id: primaryRoom.room_id,
      relevance_score: 1.0,
      role_in_room: item.is_goal ? 'goal_anchor' : 'member',
      frame_translation: `[${primaryRoom.goal_title}] ${title}`,
      layer_z: primaryRoom.layer_index ?? 0
    }];
    const sharedRooms = Array.isArray(item.shared_rooms) ? item.shared_rooms : [];
    const roomFrames = { [primaryRoom.room_id]: memberships[0].frame_translation };
    sharedRooms.forEach(sr => {
      const sRoom = _ensureGoalRoomForCluster(sr, projectId);
      if (sRoom.room_id === primaryRoom.room_id) return;
      if (!sRoom.contained_node_ids.includes(nid)) sRoom.contained_node_ids.push(nid);
      if (!sRoom.shared_node_ids.includes(nid)) sRoom.shared_node_ids.push(nid);
      if (!primaryRoom.shared_node_ids.includes(nid)) primaryRoom.shared_node_ids.push(nid);
      const frame = `[${sRoom.goal_title}] shared_venn_io: ${title}`;
      roomFrames[sRoom.room_id] = frame;
      memberships.push({
        room_id: sRoom.room_id,
        relevance_score: 0.85,
        role_in_room: 'shared_venn_io',
        frame_translation: frame,
        layer_z: sRoom.layer_index ?? 0
      });
    });

    const node = {
      id: nid,
      node_id: nid,
      project_id: projectId,
      node_type: item.is_goal ? 'goal' : 'idea',
      type: item.is_goal ? 'goal' : 'task',
      is_goal: Boolean(item.is_goal),
      raw_parent_id: anchorNode ? anchorNode.id : null,
      room_cluster: roomTitle,
      approved: false,
      stage_state: 'STAGED_CO_THOUGHT',
      question: String(item.question || '').trim(),
      ai_explanation: doAction,
      human_logic: rawSeg,
      ai_logic: `IF [${ifInputs.join(', ') || 'trigger'}] -> DO ${doAction} -> THEN [${thenOutputs.join(', ') || title}]`,
      room_memberships: memberships,
      room_frames: roomFrames,
      logic_contract: {
        if_inputs: ifInputs,
        do_action: doAction,
        then_outputs: thenOutputs,
        unbound_ifs: [],
        dead_end_outputs: [],
        link_edges: [],
        provisional: true
      },
      raw_immutable: Object.freeze({
        text: rawSeg,
        raw_text: rawSeg,
        source: opts.source || 'implied_logic_ingest',
        source_artifact: opts.source || 'implied_logic_ingest',
        timestamp: new Date().toISOString(),
        content_hash: sha256Sync(rawSeg)
      }),
      human_layer: {
        summary: title,
        raw_notes: rawSeg,
        spatial_pos: { x: 160 + idx * 240, y: 180, z: primaryRoom.layer_index ?? 0 },
        manual_override_lock: false
      },
      ai_layer: {
        room_cluster: roomTitle,
        source_pointer: `ImpliedPath#${idx + 1}`,
        status: 'provisional',
        foreground_urgency: null,
        helper_notes: doAction,
        edges: []
      }
    };
    ensureV32NodeFields(node);
    if (typeof synthesizeLeanDraftForNode === 'function') synthesizeLeanDraftForNode(node);
    state.nodes.push(node);
    if (!primaryRoom.contained_node_ids.includes(nid)) primaryRoom.contained_node_ids.push(nid);
    createdNodes.push(node);
  });

  if (typeof syncProjectSpaceChartAndGoalRooms === 'function') {
    syncProjectSpaceChartAndGoalRooms(projectId);
  }
  const evalRes = evaluateIfThenPathAndUrgency(projectId, { skipRender: true });

  (derived.room_goal_links || []).forEach(rgl => {
    if (!rgl || !rgl.from_room || !rgl.to_room) return;
    const rmA = _ensureGoalRoomForCluster(rgl.from_room, projectId);
    const rmB = _ensureGoalRoomForCluster(rgl.to_room, projectId);
    if (rmA.room_id === rmB.room_id) return;
    if (!state.web_room_edges.some(e => e.flow_type === 'GOAL_FEEDS' && e.from_room_id === rmA.room_id && e.to_room_id === rmB.room_id)) {
      state.web_room_edges.push({
        from_room_id: rmA.room_id,
        to_room_id: rmB.room_id,
        flow_type: 'GOAL_FEEDS',
        via_output: rgl.via_output || '',
        shared_node_ids: [],
        relevance_weight: 0.85
      });
    }
  });

  if (Array.isArray(thread)) {
    thread.push({ role: 'user', text: cleanText, images: [], files: [] });
    const roomCount = new Set(createdNodes.map(n => n.room_cluster)).size;
    const unboundSummary = evalRes.unboundTotal > 0
      ? ` Flagged ${evalRes.unboundTotal} unbound IF prerequisite(s) driving urgency.`
      : ' All implied IF inputs are satisfied.';
    thread.push({
      role: 'ai',
      text: `🧭 Derived ${createdNodes.length} provisional node(s) across ${roomCount} Goal Room(s) with ${evalRes.feedsEdgesCount} IF -> THEN link(s).${unboundSummary}`,
      pseudocode: '',
      staged_fix: ''
    });
  }

  if (!opts.skipSync && typeof syncState === 'function') syncState();
  if (!opts.skipRender && typeof renderAll === 'function') renderAll();
  return {
    ok: true,
    status: 'derived_provisional',
    createdNodes,
    evalRes
  };
}
