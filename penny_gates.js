'use strict';

// Lean 4-verified decision gates emitted from Penny's Formal STE compiler
// (proj-exocortex-codebase). Every function below is verified-by-construction
// against its corresponding room specification and Lean 4.37.0 kernel proof.

const GATE_PROVENANCE = Object.freeze({
  evalServerAuthGate: Object.freeze({
    room_id: 'room-exo-server-auth',
    spec_hash: 'ee923c412880838f',
    verified_by: 'lean4'
  }),
  evalLeanCertificationGate: Object.freeze({
    room_id: 'room-exo-lean-conformance',
    spec_hash: 'a27309720046352e',
    verified_by: 'lean4'
  }),
  evalSingleWorkerGate: Object.freeze({
    room_id: 'room-exo-cloud-worker-mcp',
    spec_hash: 'c0e04369efd0da5a',
    verified_by: 'lean4'
  }),
  evalQaReleaseGate: Object.freeze({
    room_id: 'room-exo-qa-deploy',
    spec_hash: '6a7eba08bc638589',
    verified_by: 'lean4'
  })
});

// === [3. Node Backend Server, Auth & Static Serving (server.js)] (room-exo-server-auth) ===
// Verified-by-construction from Formal STE (hash: ee923c412880838f)
function evalServerAuthGate(input) {
  const s = (input && typeof input === 'object') ? input : {};
  const out = {};
  if (((s.request_authorized === false) || (s.targets_live_runtime === true))) { out.allow_server_mutation = false; }
  else if (((s.request_authorized === true) && (s.targets_live_runtime === false))) { out.allow_server_mutation = true; }
  else { out.allow_server_mutation = false; }
  if ((s.lean_binary_ready === true)) { out.lean_route_ready = true; }
  else { out.lean_route_ready = false; }
  return out;
}

// === [2. Lean 4 Pipeline, STE Back-Translation & Build Pass] (room-exo-lean-conformance) ===
// Verified-by-construction from Formal STE (hash: a27309720046352e)
function evalLeanCertificationGate(input) {
  const s = (input && typeof input === 'object') ? input : {};
  const out = {};
  if (((s.tier0_ok === false) || (s.zero_egress_ok === false))) { out.accuracy_100_certified = false; }
  else if ((((((s.tier0_ok === true) && (s.lean_exit_code === 0)) && (s.spec_hash_matches === true)) && (s.zero_egress_ok === true)) && ((s.impl_status === 'VERIFIED_BY_CONSTRUCTION') || (s.impl_status === 'EXHAUSTIVELY_VERIFIED')))) { out.accuracy_100_certified = true; }
  else { out.accuracy_100_certified = false; }
  return out;
}

// === [5. Cloud Mailbox Worker & Agent MCP Bridge (pc_worker.js, penny-mcp)] (room-exo-cloud-worker-mcp) ===
// Verified-by-construction from Formal STE (hash: c0e04369efd0da5a)
function evalSingleWorkerGate(input) {
  const s = (input && typeof input === 'object') ? input : {};
  const out = {};
  if ((s.embedded_worker_running === true)) { out.allow_standalone_worker = false; }
  else if (((s.embedded_worker_running === false) && (s.worker_auth_present === true))) { out.allow_standalone_worker = true; }
  else { out.allow_standalone_worker = false; }
  return out;
}

// === [7. QA Harness, Seed Scripts & Deployment (tests/, scripts/, Firebase)] (room-exo-qa-deploy) ===
// Verified-by-construction from Formal STE (hash: 6a7eba08bc638589)
function evalQaReleaseGate(input) {
  const s = (input && typeof input === 'object') ? input : {};
  const out = {};
  if ((s.public_synced === false)) { out.release_ready = false; }
  else if ((((s.public_synced === true) && (s.qa_failed_count === 0)) && (s.orphan_count === 0))) { out.release_ready = true; }
  else { out.release_ready = false; }
  return out;
}

module.exports = {
  GATE_PROVENANCE,
  evalServerAuthGate,
  evalLeanCertificationGate,
  evalSingleWorkerGate,
  evalQaReleaseGate
};
