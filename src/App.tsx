import { useEffect, useRef, useState } from "react";
import {
  Engine,
  Scene,
  UniversalCamera,
  HemisphericLight,
  Vector3,
  MeshBuilder,
  AbstractMesh,
  Color3
} from "@babylonjs/core";

import { SCENES } from "./world/scenes";
import type { WorldState } from "./world/types";

/* =========================
   Action Types
========================= */
type Action =
  | { type: "MOVE_TO"; id: string }
  | { type: "PICKUP"; id: string }
  | { type: "DROP" };

function prettyAction(a: Action) {
  if (a.type === "DROP") return "DROP()";
  return `${a.type}(${(a as any).id ?? ""})`;
}

/* =========================
   Replay Log Types
========================= */
type TraceRecord = {
  ts: number;
  scene: string;
  command: string;
  actions: Action[];
  ok: boolean;
  error?: string;
};

/* =========================
   NL Parsing
========================= */
function normalize(s: string) {
  return s.trim().toLowerCase().replace(/[^\w\s]/g, "");
}

function parseCommandToActions(
  cmdRaw: string,
  resolveId: (hint: string) => string | null
): Action[] | null {
  const cmd = normalize(cmdRaw);
  if (!cmd) return null;

  // DROP
  if (cmd === "drop" || cmd === "put down" || cmd === "drop it") {
    return [{ type: "DROP" }];
  }

  // GO TO / MOVE TO
  if (cmd.startsWith("go to ") || cmd.startsWith("move to ") || cmd.startsWith("walk to ")) {
    const hint = cmd.replace(/^(go to|move to|walk to)\s+/, "");
    const id = resolveId(hint);
    if (!id) return null;
    return [{ type: "MOVE_TO", id }];
  }

  // PICK UP / GRAB
  if (cmd.startsWith("pick up ") || cmd.startsWith("pickup ") || cmd.startsWith("grab ")) {
    const hint = cmd.replace(/^(pick up|pickup|grab)\s+/, "");
    const id = resolveId(hint);
    if (!id) return null;
    return [{ type: "MOVE_TO", id }, { type: "PICKUP", id }];
  }

  // shorthand
  if (cmd === "pickup box" || cmd === "pick up box") {
    const id = resolveId("box");
    if (!id) return null;
    return [{ type: "MOVE_TO", id }, { type: "PICKUP", id }];
  }
  if (cmd === "pickup sphere" || cmd === "pick up sphere") {
    const id = resolveId("sphere");
    if (!id) return null;
    return [{ type: "MOVE_TO", id }, { type: "PICKUP", id }];
  }

  return null;
}

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [selectedLabel, setSelectedLabel] = useState<string | null>(null);

  // UI state for command + trace
  const [command, setCommand] = useState("");
  const [queued, setQueued] = useState<string[]>([]);
  const [done, setDone] = useState<string[]>([]);
  const [executing, setExecuting] = useState<string | null>(null);
  const [sceneName, setSceneName] = useState<keyof typeof SCENES>("kitchen");

  // replay + metrics
  const [history, setHistory] = useState<TraceRecord[]>([]);
  const [lastTrace, setLastTrace] = useState<TraceRecord | null>(null);

  // metrics
  const [metrics, setMetrics] = useState({
    commands: 0,
    parseFails: 0,
    actionCount: 0,
    pickupsOk: 0,
    pickupsFail: 0
  });

  useEffect(() => {
    if (!canvasRef.current) return;

    const canvas = canvasRef.current;
    const engine = new Engine(canvas, true);
    const scene = new Scene(engine);

    /* =========================
       Registry + Agent State
    ========================= */

    const objectRegistry: Record<string, AbstractMesh> = {};
    let selectedObjectId: string | null = null;
    let highlightedMesh: AbstractMesh | null = null;

    let heldObjectId: string | null = null;

    // action execution state
    let actionQueue: Action[] = [];
    let activeMoveTarget: string | null = null;

    // current scene inside effect (avoid React closure bugs)
    let currentScene: keyof typeof SCENES = "kitchen";

    // step-by-step timing
    let lastActionTime = 0;
    const ACTION_DELAY_MS = 350;

    // keep the render-loop alive once created
    let disposed = false;

    /* =========================
       Scene Physics
    ========================= */
    scene.gravity = new Vector3(0, -0.2, 0);
    scene.collisionsEnabled = true;

    /* =========================
       Agent Camera
    ========================= */
    const camera = new UniversalCamera("agent", Vector3.Zero(), scene);
    camera.setTarget(new Vector3(0, 1.6, 0));
    camera.attachControl(canvas, true);

    camera.inputs.addKeyboard();
    camera.keysUp = [87];
    camera.keysDown = [83];
    camera.keysLeft = [65];
    camera.keysRight = [68];

    camera.speed = 0.3;
    camera.angularSensibility = 2500;

    camera.applyGravity = true;
    camera.checkCollisions = true;
    camera.ellipsoid = new Vector3(0.5, 0.8, 0.5);

    canvas.tabIndex = 0;
    canvas.focus();
    canvas.addEventListener("click", () => {
      canvas.focus();
      canvas.requestPointerLock?.();
    });

    /* =========================
       Lighting + Ground
    ========================= */
    new HemisphericLight("light", new Vector3(0, 1, 0), scene);

    const ground = MeshBuilder.CreateGround("ground", { width: 20, height: 20 }, scene);
    ground.checkCollisions = true;

    /* =========================
       World Management
    ========================= */

    function clearWorld() {
      for (const id in objectRegistry) {
        objectRegistry[id].dispose();
        delete objectRegistry[id];
      }
      selectedObjectId = null;
      setSelectedLabel(null);
      highlightedMesh = null;
      heldObjectId = null;
      activeMoveTarget = null;
      actionQueue = [];
      setQueued([]);
      setDone([]);
      setExecuting(null);
      setErrorMessage(null);
    }

    function loadWorld(world: WorldState) {
      camera.position = new Vector3(...world.agentStart);
      camera.setTarget(new Vector3(0, 1.6, 0));

      for (const obj of world.objects) {
        const mesh =
          obj.type === "box"
            ? MeshBuilder.CreateBox(obj.id, { size: 1 }, scene)
            : MeshBuilder.CreateSphere(obj.id, { diameter: 1 }, scene);

        mesh.position = new Vector3(...obj.position);
        mesh.checkCollisions = true;
        mesh.isPickable = true;

        objectRegistry[obj.id] = mesh;
      }
    }

    function loadScene(name: keyof typeof SCENES) {
      currentScene = name; // ✅ important
      clearWorld();
      loadWorld(SCENES[name]);
      setSceneName(name);
    }

    // initial
    loadScene("kitchen");

    /* =========================
       Helpers
    ========================= */

    function distanceTo(id: string): number {
      const mesh = objectRegistry[id];
      if (!mesh) return Infinity;
      const d = mesh.position.subtract(camera.position);
      d.y = 0;
      return d.length();
    }

    // Color semantics:
    // - ORANGE: inferred grounding
    // - BLUE: executing
    // - RED: selected
    // - GREEN: success (held)
    function highlight(id: string | null, color: Color3) {
      if (highlightedMesh) highlightedMesh.renderOutline = false;
      highlightedMesh = null;

      if (!id) return;
      const mesh = objectRegistry[id];
      if (!mesh) return;

      mesh.outlineColor = color;
      mesh.outlineWidth = 0.12;
      mesh.renderOutline = true;
      highlightedMesh = mesh;
    }

    function resolveIdFromHint(hintRaw: string): string | null {
      const hint = normalize(hintRaw);

      // Direct hit
      if (objectRegistry[hint]) return hint;

      const ids = Object.keys(objectRegistry);

      // prefer selected if matches
      if (selectedObjectId && selectedObjectId.includes(hint)) return selectedObjectId;

      const byContains = ids.filter(id => id.includes(hint));
      if (byContains.length > 0) return byContains[0];

      if (hint.includes("box")) return ids.find(id => id.includes("box")) ?? null;
      if (hint.includes("sphere") || hint.includes("ball")) return ids.find(id => id.includes("sphere")) ?? null;

      return null;
    }

    function resolveRegistryIdFromMesh(mesh: AbstractMesh | null | undefined): string | null {
      if (!mesh) return null;
      if (mesh.id in objectRegistry) return mesh.id;

      let cur: any = mesh;
      for (let i = 0; i < 6; i++) {
        cur = cur?.parent;
        if (!cur) break;
        if (cur.id && cur.id in objectRegistry) return cur.id;
      }
      return null;
    }

    /* =========================
       Agent Actions
    ========================= */

    function moveToTick(id: string): boolean {
      const target = objectRegistry[id];
      if (!target) return true;

      const delta = target.position.subtract(camera.position);
      delta.y = 0;

      if (delta.length() < 1.0) return true;

      camera.position.addInPlace(delta.normalize().scale(0.05));
      return false;
    }

    function pickup(id: string) {
      if (heldObjectId) {
        setErrorMessage("Hands already full");
        setMetrics(m => ({ ...m, pickupsFail: m.pickupsFail + 1 }));
        return false;
      }
      if (distanceTo(id) > 1.2) {
        setErrorMessage("Too far to pick up");
        setMetrics(m => ({ ...m, pickupsFail: m.pickupsFail + 1 }));
        return false;
      }

      const mesh = objectRegistry[id];
      if (!mesh) {
        setErrorMessage("Object not found");
        setMetrics(m => ({ ...m, pickupsFail: m.pickupsFail + 1 }));
        return false;
      }

      mesh.setParent(camera);
      mesh.position = new Vector3(0.4, -0.3, 1);
      mesh.checkCollisions = false;

      heldObjectId = id;
      highlight(id, new Color3(0, 1, 0));
      setMetrics(m => ({ ...m, pickupsOk: m.pickupsOk + 1 }));
      setErrorMessage(null);
      return true;
    }

    function drop() {
      if (!heldObjectId) {
        setErrorMessage("Not holding anything");
        return false;
      }

      const mesh = objectRegistry[heldObjectId];
      if (!mesh) {
        heldObjectId = null;
        setErrorMessage("Held object missing");
        return false;
      }

      mesh.setParent(null);
      mesh.rotation = Vector3.Zero();
      mesh.scaling = Vector3.One();

      const fwd = camera.getForwardRay().direction;
      const p = camera.position.add(fwd.scale(1.2));
      mesh.position = new Vector3(p.x, 0.5, p.z);

      mesh.checkCollisions = true;
      mesh.renderOutline = false;

      heldObjectId = null;
      setErrorMessage(null);
      return true;
    }

    /* =========================
       Selection (click)
    ========================= */

    scene.onPointerDown = () => {
      const pick = scene.pick(scene.pointerX, scene.pointerY);
      if (!pick?.hit) return;

      const id = resolveRegistryIdFromMesh(pick.pickedMesh);
      if (!id) return;

      selectedObjectId = id;
      setSelectedLabel(id);
      highlight(id, new Color3(1, 0, 0));
    };

    /* =========================
       Action Queue Utilities
========================= */

    function syncQueuedUI() {
      setQueued(actionQueue.map(prettyAction));
    }

    function enqueue(actions: Action[]) {
      actionQueue = [...actionQueue, ...actions];
      syncQueuedUI();
      // ✅ Make execution start immediately after a submit (instead of waiting for R / timing edge cases)
      lastActionTime = 0;
    }

    function markDone(a: Action) {
      setDone(prev => [prettyAction(a), ...prev].slice(0, 10));
      syncQueuedUI();
    }

    /* =========================
       NL Submit / Replay Hooks
    ========================= */

    function recordTrace(rec: TraceRecord) {
      setLastTrace(rec);
      setHistory(h => [rec, ...h].slice(0, 20));
    }

    (window as any).__LINGBOT_SUBMIT = (cmd: string) => {
      setMetrics(m => ({ ...m, commands: m.commands + 1 }));

      const acts = parseCommandToActions(cmd, resolveIdFromHint);
      if (!acts) {
        setMetrics(m => ({ ...m, parseFails: m.parseFails + 1 }));
        setErrorMessage("Could not parse command (try: 'pick up box', 'go to sphere', 'drop')");
        recordTrace({
          ts: Date.now(),
          scene: String(currentScene),
          command: cmd,
          actions: [],
          ok: false,
          error: "parse_failed"
        });
        return;
      }

      // Grounding highlight: target is first action with id
      const target = (acts.find(a => a.type === "MOVE_TO" || a.type === "PICKUP") as any)?.id as
        | string
        | undefined;
      if (target) highlight(target, new Color3(1, 0.6, 0)); // ORANGE inferred

      setMetrics(m => ({ ...m, actionCount: m.actionCount + acts.length }));
      enqueue(acts);
      setErrorMessage(null);

      recordTrace({
        ts: Date.now(),
        scene: String(currentScene),
        command: cmd,
        actions: acts,
        ok: true
      });
    };

    (window as any).__LINGBOT_REPLAY_LAST = () => {
      if (!lastTrace || lastTrace.actions.length === 0) {
        setErrorMessage("No trace to replay yet");
        return;
      }
      enqueue(lastTrace.actions);
      setErrorMessage(null);
    };

    /* =========================
       Event Panel Hook
    ========================= */
    (window as any).__LINGBOT_EVENT = (evt: any) => {
      if (evt.type === "SPAWN_BOX") {
        const id = evt.id ?? `box_${Date.now()}`;
        const mesh = MeshBuilder.CreateBox(id, { size: 1 }, scene);
        mesh.position = new Vector3(...(evt.position ?? [0, 0.5, 0]));
        mesh.checkCollisions = true;
        mesh.isPickable = true;
        objectRegistry[id] = mesh;
      }

      if (evt.type === "SPAWN_SPHERE") {
        const id = evt.id ?? `sphere_${Date.now()}`;
        const mesh = MeshBuilder.CreateSphere(id, { diameter: 1 }, scene);
        mesh.position = new Vector3(...(evt.position ?? [1, 0.5, 1]));
        mesh.checkCollisions = true;
        mesh.isPickable = true;
        objectRegistry[id] = mesh;
      }

      if (evt.type === "REMOVE_SELECTED") {
        if (!selectedObjectId || !(selectedObjectId in objectRegistry)) {
          setErrorMessage("No valid object selected to remove");
          return;
        }

        // If held, clear hand state
        if (heldObjectId === selectedObjectId) heldObjectId = null;

        // Clear highlight
        if (highlightedMesh) {
          highlightedMesh.renderOutline = false;
          highlightedMesh = null;
        }

        objectRegistry[selectedObjectId].dispose();
        delete objectRegistry[selectedObjectId];

        selectedObjectId = null;
        setSelectedLabel(null);
        setErrorMessage(null);
      }

      if (evt.type === "RESET_SCENE") {
        // ✅ must use currentScene or explicit passed value (NOT React state)
        loadScene(currentScene);
      }
    };

    /* =========================
       Key Bindings (with cleanup)
    ========================= */
    const onKeyDown = (e: KeyboardEvent) => {
      // Don't steal 1/2/R while typing in input
      const t = e.target as HTMLElement | null;
      const typing = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA");
      if (typing) return;

      if (e.key === "1") loadScene("kitchen");
      if (e.key === "2") loadScene("office");

      // quick actions
      if (e.key === "e" && selectedObjectId) {
        enqueue([{ type: "MOVE_TO", id: selectedObjectId }, { type: "PICKUP", id: selectedObjectId }]);
      }
      if (e.key === "q") enqueue([{ type: "DROP" }]);

      // replay
      if (e.key === "r") (window as any).__LINGBOT_REPLAY_LAST?.();
    };

    window.addEventListener("keydown", onKeyDown);

    /* =========================
       Render Loop: step-by-step execution
    ========================= */
    engine.runRenderLoop(() => {
      if (disposed) return;

      const now = performance.now();

      // If we are moving, we keep ticking movement every frame (not delayed)
      if (activeMoveTarget) {
        const doneMove = moveToTick(activeMoveTarget);
        if (doneMove) {
          const finished: Action = { type: "MOVE_TO", id: activeMoveTarget };
          activeMoveTarget = null;

          // consume MOVE_TO (head)
          if (actionQueue.length > 0 && actionQueue[0].type === "MOVE_TO") {
            actionQueue = actionQueue.slice(1);
            markDone(finished);
          }

          setExecuting(null);
          // allow next action after delay window
          lastActionTime = now;
        }
      } else {
        // Not moving: we can start/execute next action after delay
        if (actionQueue.length > 0 && now - lastActionTime > ACTION_DELAY_MS) {
          lastActionTime = now;
          const next = actionQueue[0];

          setExecuting(prettyAction(next));

          if (next.type === "MOVE_TO") {
            activeMoveTarget = next.id;
            highlight(next.id, new Color3(0.2, 0.8, 1)); // BLUE executing
          } else if (next.type === "PICKUP") {
            const ok = pickup(next.id);
            // consume if success OR object missing (avoid infinite queue)
            if (ok || !objectRegistry[next.id]) {
              actionQueue = actionQueue.slice(1);
              markDone(next);
              setExecuting(null);
            }
          } else if (next.type === "DROP") {
            const ok = drop();
            if (ok) {
              actionQueue = actionQueue.slice(1);
              markDone(next);
              setExecuting(null);
            }
          }
        }
      }

      scene.render();
    });

    const onResize = () => engine.resize();
    window.addEventListener("resize", onResize);

    return () => {
      disposed = true;
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onResize);

      // clear hooks so HMR doesn't keep old ones around
      (window as any).__LINGBOT_SUBMIT = undefined;
      (window as any).__LINGBOT_EVENT = undefined;
      (window as any).__LINGBOT_REPLAY_LAST = undefined;

      engine.dispose();
    };
  }, []); // ✅ MUST be [] — do not depend on sceneName/lastTrace or you’ll recreate engine & break input/trace

  /* =========================
     UI (React overlay)
  ========================= */
  function submitCmd() {
    (window as any).__LINGBOT_SUBMIT?.(command);
    setCommand("");
  }

  const pickupTotal = metrics.pickupsOk + metrics.pickupsFail;
  const pickupRate = pickupTotal === 0 ? 0 : Math.round((metrics.pickupsOk / pickupTotal) * 100);
  const avgActions = metrics.commands === 0 ? 0 : (metrics.actionCount / metrics.commands).toFixed(2);

  return (
    <>
      <canvas ref={canvasRef} style={{ width: "100vw", height: "100vh", display: "block" }} />

      {/* Event Panel */}
      <div
        style={{
          position: "fixed",
          top: 16,
          left: 16,
          background: "rgba(0,0,0,0.7)",
          color: "white",
          padding: 12,
          borderRadius: 8,
          width: 240
        }}
      >
        <div style={{ fontWeight: 700, marginBottom: 8 }}>Events</div>
        <button
          onClick={() => (window as any).__LINGBOT_EVENT?.({ type: "SPAWN_BOX" })}
          style={{ width: "100%", marginBottom: 6 }}
        >
          Spawn Box
        </button>
        <button
          onClick={() => (window as any).__LINGBOT_EVENT?.({ type: "SPAWN_SPHERE" })}
          style={{ width: "100%", marginBottom: 6 }}
        >
          Spawn Sphere
        </button>
        <button
          onClick={() => (window as any).__LINGBOT_EVENT?.({ type: "REMOVE_SELECTED" })}
          style={{ width: "100%", marginBottom: 6 }}
        >
          Remove Selected
        </button>
        <button
          onClick={() => (window as any).__LINGBOT_EVENT?.({ type: "RESET_SCENE" })}
          style={{ width: "100%", marginBottom: 6 }}
        >
          Reset Scene
        </button>
        <button onClick={() => (window as any).__LINGBOT_REPLAY_LAST?.()} style={{ width: "100%" }}>
          Replay Last (R)
        </button>

        <div style={{ marginTop: 10, fontSize: 12, opacity: 0.9 }}>
          Scene: <b>{sceneName}</b>
          <br />
          Keys: <b>1</b>=kitchen, <b>2</b>=office, <b>R</b>=replay
          <br />
          Selected: <b>{selectedLabel ?? "none"}</b>
        </div>
      </div>

      {/* NL Command Box */}
      <div
        style={{
          position: "fixed",
          bottom: 16,
          left: 16,
          background: "rgba(0,0,0,0.7)",
          color: "white",
          padding: 12,
          borderRadius: 8,
          width: 420
        }}
      >
        <div style={{ fontWeight: 700, marginBottom: 8 }}>Command</div>
        <div style={{ display: "flex", gap: 8 }}>
          <input
            value={command}
            onChange={(e) => setCommand(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") submitCmd();
            }}
            placeholder={`Try: "pick up box", "go to sphere", "drop"`}
            style={{ flex: 1, padding: 8, borderRadius: 6, border: "1px solid #555" }}
          />
          <button onClick={submitCmd} style={{ padding: "8px 12px" }}>
            Run
          </button>
        </div>
        {executing && (
          <div style={{ marginTop: 8, fontSize: 12, opacity: 0.9 }}>
            Executing: <b style={{ fontFamily: "monospace" }}>{executing}</b>
          </div>
        )}
      </div>

      {/* Action Trace */}
      <div
        style={{
          position: "fixed",
          top: 16,
          right: 16,
          background: "rgba(0,0,0,0.7)",
          color: "white",
          padding: 12,
          borderRadius: 8,
          width: 300
        }}
      >
        <div style={{ fontWeight: 700, marginBottom: 8 }}>Action Trace</div>

        <div style={{ fontSize: 12, opacity: 0.9, marginBottom: 6 }}>Queued</div>
        <div style={{ fontFamily: "monospace", fontSize: 12, minHeight: 80 }}>
          {queued.length === 0 ? (
            <span style={{ opacity: 0.7 }}>(empty)</span>
          ) : (
            queued.slice(0, 8).map((x, i) => <div key={i}>• {x}</div>)
          )}
        </div>

        <div style={{ fontSize: 12, opacity: 0.9, marginTop: 10, marginBottom: 6 }}>Done</div>
        <div style={{ fontFamily: "monospace", fontSize: 12, minHeight: 80 }}>
          {done.length === 0 ? (
            <span style={{ opacity: 0.7 }}>(none)</span>
          ) : (
            done.slice(0, 10).map((x, i) => <div key={i}>✓ {x}</div>)
          )}
        </div>
      </div>

      {/* Metrics Panel */}
      <div
        style={{
          position: "fixed",
          bottom: 16,
          right: 16,
          background: "rgba(0,0,0,0.7)",
          color: "white",
          padding: 12,
          borderRadius: 8,
          width: 260
        }}
      >
        <div style={{ fontWeight: 700, marginBottom: 8 }}>Metrics</div>
        <div style={{ fontSize: 12, lineHeight: 1.6 }}>
          Commands: <b>{metrics.commands}</b>
          <br />
          Parse fails: <b>{metrics.parseFails}</b>
          <br />
          Avg actions/command: <b>{avgActions}</b>
          <br />
          Pickup success: <b>{pickupRate}%</b>
          <br />
          Trace history: <b>{history.length}</b>
        </div>
      </div>

      {/* Error Toast */}
      {errorMessage && (
        <div
          style={{
            position: "fixed",
            top: 90,
            left: "50%",
            transform: "translateX(-50%)",
            background: "rgba(255,0,0,0.8)",
            color: "white",
            padding: "10px 14px",
            borderRadius: 8,
            maxWidth: 520
          }}
        >
          {errorMessage}
        </div>
      )}
    </>
  );
}
