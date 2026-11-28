import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  MAX_INSTRUCTION_LENGTH, MAX_MISSION_LENGTH, MAX_MODEL_LENGTH,
  MAX_PROVIDER_LENGTH, MAX_ROSTER_AGENTS, MAX_STRENGTH_LENGTH,
} from "../../shared/limits";
import { api, type ApiRequest, type ApiResponse } from "./api";
import { Plaza3D, type PlazaAgent } from "./Plaza3D";
import { DECK_THEMES, type SceneTheme } from "./missionDeck";
import { characterDataUrl } from "./characters";
import {
BUBBLES,
MISSION_PRESETS,
ROLES,
buildContribution,
buildSynthesis,
roleRank,
shortName,
suggestRoleForModel,
} from "./catalog";

type Agent = ApiResponse<"listAgents">["agents"][number];
type UpdateAgentArgs = ApiRequest<"updateAgent">;
type AddAgentArgs = ApiRequest<"addAgent">;
type SaveRunArgs = ApiRequest<"saveRun">;

type StepStatus = "thinking" | "done";
interface LiveStep {
  agentId: number;
  provider: string;
  model: string;
  label: string;
  role: string;
  color: string;
  charKey: string;
  headline: string;
  text: string;
  status: StepStatus;
}
interface LogEntry {
  time: string;
  text: string;
}
type Phase = "idle" | "running" | "done" | "stopped";

const ROLE_LIST: string[] = [...ROLES];

function nowTime(): string {
  return new Date().toLocaleTimeString("id-ID", { hour12: false });
}

function formatDuration(ms: number): string {
  const totalSec = ms / 1000;
  if (totalSec < 60) {
    return `${totalSec.toLocaleString("id-ID", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} dtk`;
  }
  const m = Math.floor(totalSec / 60);
  const s = Math.floor(totalSec % 60);
  return `${m} mnt ${String(s).padStart(2, "0")} dtk`;
}

function formatDate(iso: string): string {
  return new Intl.DateTimeFormat("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/* ---------- Ikon garis tipis (SVG) ---------- */
function Icon({ d, size = 18 }: { d: string; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  );
}
const I = {
  play: "M8 5.5v13l11-6.5z",
  stop: "M7 7h10v10H7z",
  copy: "M9 9h10v12H9z M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1",
  trash: "M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13 M10 11v6 M14 11v6",
  plus: "M12 5v14 M5 12h14",
  reset: "M3 12a9 9 0 1 0 3-6.7 M3 4v5h5",
  check: "M4 12.5l5 5L20 6.5",
  chevron: "M6 9l6 6 6-6",
  cube: "M12 3l8 4.5v9L12 21l-8-4.5v-9z M12 12l8-4.5 M12 12L4 7.5 M12 12v9",
};

function PanelTitle({ children, right }: { children: string; right?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 className="flex items-center gap-2 font-display text-lg font-semibold text-[var(--ink)]">
        <span className="inline-block h-2.5 w-2.5 bg-[var(--ink)]" aria-hidden="true" />
        {children}
      </h2>
      {right}
    </div>
  );
}

const DECK_THEME_IDS = ["fuji", "burj", "space"] as const;

const panelCls =
  "rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-4 text-[var(--ink)] shadow-[0_12px_32px_rgba(0,0,0,0.35)] sm:p-5";
const inputCls =
  "w-full rounded-md border border-[var(--border)] bg-white/60 px-3 py-2 text-base text-[var(--ink)] placeholder:text-[var(--dim)]";
const labelCls = "mb-1 block text-sm font-semibold text-[var(--ink)]";

/* ---------- Editor satu agen ---------- */
function AgentEditor({
  agent,
  onUpdate,
  onRequestDelete,
  deleteDisabled,
  deleteNote,
}: {
  agent: Agent;
  onUpdate: (patch: UpdateAgentArgs) => void;
  onRequestDelete: (agent: Agent, el: HTMLElement | null) => void;
  deleteDisabled: boolean;
  deleteNote: string | null;
}) {
  const [model, setModel] = useState(agent.model);
  const [instruction, setInstruction] = useState(agent.instruction);
  const suggestion = suggestRoleForModel(model);
  const dirtyModel = model.trim() !== agent.model && model.trim().length > 0;
  const dirtyInstruction = instruction !== agent.instruction;

  return (
    <div className="spring-in mt-3 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-3 sm:p-4">
      <div className="flex items-start gap-3">
        <img
          src={characterDataUrl(agent.charKey, agent.color)}
          alt=""
          width={52}
          height={52}
          className="pixel-img shrink-0 rounded-md border border-[var(--border)] bg-[var(--ground-2)]"
        />
        <div className="min-w-0">
          <p className="font-display text-base font-semibold leading-tight">
            {agent.provider} · {agent.model}
          </p>
          <p className="mt-1 text-sm leading-snug text-[var(--ink-soft)]">{agent.strength}</p>
        </div>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor={`model-${agent.id}`} className={labelCls}>
            Nama model
          </label>
          <input
            id={`model-${agent.id}`}
            className={inputCls}
            maxLength={MAX_MODEL_LENGTH}
            value={model}
            onChange={(e) => setModel(e.target.value)}
          />
          {suggestion && suggestion !== agent.role && (
            <button
              type="button"
              className="mt-2 inline-flex min-h-9 items-center gap-1.5 rounded-full border border-[var(--ink)] px-3 text-sm font-semibold"
              onClick={() => onUpdate({ id: agent.id, role: suggestion })}
            >
              Saran role untuk model ini: {suggestion}
            </button>
          )}
          {dirtyModel && (
            <button
              type="button"
              className="mt-2 ml-2 inline-flex min-h-9 items-center rounded-md bg-[var(--ink)] px-3 text-sm font-semibold text-[var(--surface)]"
              onClick={() => onUpdate({ id: agent.id, model: model.trim() })}
            >
              Simpan model
            </button>
          )}
        </div>
        <div>
          <label htmlFor={`role-${agent.id}`} className={labelCls}>
            Role
          </label>
          <select
            id={`role-${agent.id}`}
            className={inputCls}
            value={agent.role}
            onChange={(e) => onUpdate({ id: agent.id, role: e.target.value as UpdateAgentArgs["role"] })}
          >
            {ROLE_LIST.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
          <p className="mt-1 text-xs text-[var(--dim)]">
            Role menentukan urutan bicara dan jenis kontribusi agen saat misi berjalan.
          </p>
        </div>
      </div>

      <div className="mt-3">
        <label htmlFor={`instruksi-${agent.id}`} className={labelCls}>
          Instruksi kustom <span className="font-normal text-[var(--dim)]">(opsional)</span>
        </label>
        <textarea
          id={`instruksi-${agent.id}`}
          className={inputCls}
          rows={2}
          maxLength={MAX_INSTRUCTION_LENGTH}
          placeholder="cth. Selalu jawab dengan poin-poin singkat dan satu contoh nyata."
          value={instruction}
          onChange={(e) => setInstruction(e.target.value)}
        />
        <p className="mt-1 text-xs text-[var(--dim)]">Instruksi disimpan di profil agen. Misi simulasi memakai template tetap.</p>
        {dirtyInstruction && (
          <button
            type="button"
            className="mt-2 inline-flex min-h-9 items-center rounded-md bg-[var(--ink)] px-3 text-sm font-semibold text-[var(--surface)]"
            onClick={() => onUpdate({ id: agent.id, instruction: instruction })}
          >
            Simpan instruksi
          </button>
        )}
      </div>

      <div className="mt-3 border-t border-[var(--border)] pt-3">
        <button
          type="button"
          disabled={deleteDisabled}
          aria-label={`Hapus ${shortName(agent.model)}`}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-[var(--danger)] px-3 text-sm font-semibold text-[var(--danger)] disabled:cursor-not-allowed disabled:opacity-40"
          onClick={(e) => onRequestDelete(agent, e.currentTarget)}
        >
          <Icon d={I.trash} size={15} /> Hapus agen
        </button>
        {deleteNote && (
          <p className="mt-1.5 text-xs font-medium text-[var(--dim)]">{deleteNote}</p>
        )}
        <p className="mt-1.5 text-xs text-[var(--dim)]">
          {agent.isCustom
            ? "Agen kustom yang dihapus hilang permanen dan harus ditambah ulang bila dibutuhkan."
            : "Agen bawaan yang dihapus bisa dikembalikan lewat tombol Reset Roster."}
        </p>
      </div>
    </div>
  );
}

/* ---------- Form tambah agen ---------- */
function AddAgentForm({
  onAdd,
  onCancel,
  pending,
}: {
  onAdd: (a: AddAgentArgs) => void;
  onCancel: () => void;
  pending: boolean;
}) {
  const [provider, setProvider] = useState("");
  const [model, setModel] = useState("");
  const [role, setRole] = useState<string>("Peneliti");
  const [strength, setStrength] = useState("");
  const [error, setError] = useState("");
  const suggestion = suggestRoleForModel(model);

  return (
    <form
      className="spring-in mt-3 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-3 sm:p-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!provider.trim() || !model.trim()) {
          setError("Provider dan model wajib diisi.");
          return;
        }
        setError("");
        onAdd({ provider: provider.trim(), model: model.trim(), role: role as AddAgentArgs["role"], instruction: "", strength: strength.trim() });
      }}
    >
      <p className="font-display text-base font-semibold">Tambah agen kustom</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="baru-provider" className={labelCls}>Provider</label>
          <input
            id="baru-provider"
            className={inputCls}
            required
            maxLength={MAX_PROVIDER_LENGTH}
            placeholder="cth. Cohere"
            value={provider}
            onChange={(e) => setProvider(e.target.value)}
          />
        </div>
        <div>
          <label htmlFor="baru-model" className={labelCls}>Model</label>
          <input
            id="baru-model"
            className={inputCls}
            required
            maxLength={MAX_MODEL_LENGTH}
            placeholder="cth. Command R+"
            value={model}
            onChange={(e) => setModel(e.target.value)}
          />
        </div>
        <div>
          <label htmlFor="baru-role" className={labelCls}>Role</label>
          <select
            id="baru-role"
            className={inputCls}
            value={role}
            onChange={(e) => setRole(e.target.value)}
          >
            {ROLE_LIST.map((r) => (
              <option key={r} value={r}>{r}</option>
            ))}
          </select>
          {suggestion && suggestion !== role && (
            <button
              type="button"
              className="mt-2 inline-flex min-h-9 items-center rounded-full border border-[var(--ink)] px-3 text-sm font-semibold"
              onClick={() => setRole(suggestion)}
            >
              Saran otomatis: {suggestion}
            </button>
          )}
        </div>
        <div>
          <label htmlFor="baru-kuat" className={labelCls}>
            Kekuatan singkat <span className="font-normal text-[var(--dim)]">(opsional)</span>
          </label>
          <input
            id="baru-kuat"
            className={inputCls}
            maxLength={MAX_STRENGTH_LENGTH}
            placeholder="cth. Kuat dalam penalaran rantai panjang."
            value={strength}
            onChange={(e) => setStrength(e.target.value)}
          />
        </div>
      </div>
      {error && <p className="mt-2 text-sm font-semibold text-[var(--danger)]">{error}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="submit"
          disabled={pending}
          className="inline-flex items-center gap-1.5 rounded-md bg-[var(--ink)] px-4 text-sm font-bold text-[var(--surface)] disabled:opacity-50"
        >
          <Icon d={I.plus} size={15} /> Tambahkan ke roster
        </button>
        <button
          type="button"
          className="inline-flex items-center rounded-md border border-[var(--ink)] px-4 text-sm font-semibold"
          onClick={onCancel}
        >
          Batal
        </button>
      </div>
    </form>
  );
}

/* ---------- Dialog konfirmasi hapus ---------- */
function ConfirmDialog({
  title,
  confirmLabel,
  pending,
  confirmDisabled,
  onConfirm,
  onCancel,
  getRestoreTarget,
  children,
}: {
  title: string;
  confirmLabel: string;
  pending?: boolean;
  confirmDisabled?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  getRestoreTarget?: () => HTMLElement | null;
  children: ReactNode;
}) {
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const cancelCbRef = useRef(onCancel);
  cancelCbRef.current = onCancel;
  const restoreRef = useRef(getRestoreTarget);
  restoreRef.current = getRestoreTarget;

  useEffect(() => {
    cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") cancelCbRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      const el = restoreRef.current?.();
      if (el && document.contains(el)) el.focus();
    };
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center p-4 sm:items-center">
      <button
        type="button"
        aria-label="Tutup dialog konfirmasi"
        className="absolute inset-0 h-full w-full cursor-default bg-black/60"
        onClick={onCancel}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="spring-in relative max-h-[85vh] w-full max-w-md overflow-y-auto rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-4 text-[var(--ink)] shadow-[0_24px_60px_rgba(0,0,0,0.5)] sm:p-5"
      >
        <h3 className="font-display text-lg font-bold">{title}</h3>
        <div className="mt-2 text-sm leading-relaxed text-[var(--ink-soft)]">{children}</div>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            className="inline-flex items-center rounded-md border border-[var(--ink)] px-4 text-sm font-semibold"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={pending || confirmDisabled}
            className="inline-flex items-center rounded-md bg-[var(--danger)] px-4 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------- Aplikasi utama ---------- */
export function App() {
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [mission, setMission] = useState("");
  const [missionError, setMissionError] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [liveSteps, setLiveSteps] = useState<LiveStep[]>([]);
  const [runTotal, setRunTotal] = useState(0);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [finalSynthesis, setFinalSynthesis] = useState<string | null>(null);
  const [runToSave, setRunToSave] = useState<SaveRunArgs | null>(null);
  const [copied, setCopied] = useState(false);
  const [stageId, setStageId] = useState<number | null>(null);
  const [bubble, setBubble] = useState<string | null>(null);
  const [ambientPaused, setAmbientPaused] = useState(false);
  const [cameraResetNonce, setCameraResetNonce] = useState(0);
  const [hiddenLabels, setHiddenLabels] = useState(0);
  const [copyError, setCopyError] = useState("");
  const [agentStatuses, setAgentStatuses] = useState<Record<number, string>>({});
  const [webglError, setWebglError] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [detailRunId, setDetailRunId] = useState<number | null>(null);
  const [checkedIds, setCheckedIds] = useState<number[]>([]);
  const [deleteTarget, setDeleteTarget] = useState<Agent | null>(null);
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const triggerRef = useRef<HTMLElement | null>(null);
  const selectAllRef = useRef<HTMLInputElement | null>(null);

  const runIdRef = useRef(0);
  const startRef = useRef(0);
  const logBoxRef = useRef<HTMLDivElement | null>(null);

  const reducedMotion = useMemo(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    [],
  );

  const agentsQuery = useQuery({
    queryKey: ["agents"],
    queryFn: () => api.listAgents({}),
  });
  const runsQuery = useQuery({
    queryKey: ["runs"],
    queryFn: () => api.listRuns({ limit: 30 }),
  });

  /* Tema latar luar: tersimpan di database; pilihan lokal diterapkan
     seketika agar ganti tema terasa langsung, lalu disimpan di server. */
  const themeQuery = useQuery({
    queryKey: ["theme"],
    queryFn: () => api.getTheme({}),
  });
  const [themeLocal, setThemeLocal] = useState<SceneTheme | null>(null);
  const [themeError, setThemeError] = useState("");
  const theme: SceneTheme = themeLocal ?? themeQuery.data?.theme ?? "fuji";
  const setThemeMut = useMutation({
    mutationFn: async (t: SceneTheme) => await api.setTheme({ theme: t }),
    onSuccess: () => {
      setThemeError("");
      queryClient.invalidateQueries({ queryKey: ["theme"] });
    },
    onError: () => {
      setThemeLocal(null);
      setThemeError(
        "Pilihan latar gagal disimpan, jadi tema dikembalikan ke yang tersimpan. Coba lagi sebentar lagi.",
      );
    },
  });
  const chooseTheme = (t: SceneTheme) => {
    if (t === theme) return;
    setThemeError("");
    setThemeLocal(t);
    setThemeMut.mutate(t);
  };

  const invalidateAgents = () =>
    queryClient.invalidateQueries({ queryKey: ["agents"] });

  const updateMut = useMutation({
    mutationFn: async (patch: UpdateAgentArgs) => await api.updateAgent(patch),
    onSuccess: invalidateAgents,
  });
  const addMut = useMutation({
    mutationFn: async (a: AddAgentArgs) => await api.addAgent(a),
    onSuccess: (res) => {
      invalidateAgents();
      setShowAdd(false);
      setSelectedId(res.id);
    },
  });
  const deleteMut = useMutation({
    mutationFn: async (a: { id: number; name: string }) =>
      await api.deleteAgent({ id: a.id }),
    onSuccess: (_res, vars) => {
      invalidateAgents();
      setDeleteError("");
      setDeleteTarget(null);
      setCheckedIds((prev) => prev.filter((x) => x !== vars.id));
      if (selectedId === vars.id) setSelectedId(null);
      window.setTimeout(
        () => document.getElementById("pilih-semua-agen")?.focus(),
        0,
      );
    },
    onError: (err, vars) => {
      invalidateAgents();
      setDeleteTarget(null);
      setDeleteError(
        `Gagal menghapus ${vars.name}: ${err instanceof Error ? err.message : "terjadi kendala."} Agen tetap ada di roster dan di ruangan 3D — coba lagi sebentar lagi.`,
      );
    },
  });
  const bulkDeleteMut = useMutation({
    mutationFn: async (p: { ids: number[]; names: string }) =>
      await api.deleteAgents({ ids: p.ids }),
    onSuccess: (_res, vars) => {
      invalidateAgents();
      setDeleteError("");
      setBulkConfirmOpen(false);
      setCheckedIds([]);
      if (selectedId !== null && vars.ids.includes(selectedId)) {
        setSelectedId(null);
      }
      window.setTimeout(
        () => document.getElementById("pilih-semua-agen")?.focus(),
        0,
      );
    },
    onError: (err, vars) => {
      invalidateAgents();
      setBulkConfirmOpen(false);
      setDeleteError(
        `Gagal menghapus ${vars.names}: ${err instanceof Error ? err.message : "terjadi kendala."} Roster sudah dimuat ulang sesuai data tersimpan — periksa daftarnya lalu coba lagi bila agennya masih ada.`,
      );
    },
  });
  const resetMut = useMutation({
    mutationFn: () => api.resetRoster({}),
    onSuccess: () => {
      invalidateAgents();
      setConfirmReset(false);
      setSelectedId(null);
    },
  });
  const saveRunMut = useMutation({
    mutationFn: async (args: SaveRunArgs) => await api.saveRun(args),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["runs"] });
      pushLog("Hasil akhir tersimpan di Riwayat.");
    },
  });
  const deleteRunMut = useMutation({
    mutationFn: async (id: number) => await api.deleteRun({ id }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["runs"] }),
  });

  const agents = agentsQuery.data?.agents ?? [];
  const activeAgents = useMemo(
    () =>
      agents
        .filter((a) => a.active)
        .slice()
        .sort((x, y) => roleRank(x.role) - roleRank(y.role) || x.sortOrder - y.sortOrder),
    [agents],
  );
  const selectedAgent = agents.find((a) => a.id === selectedId) ?? null;
  const stageAgent = agents.find((a) => a.id === stageId) ?? null;

  const checkedAgents = useMemo(
    () => agents.filter((a) => checkedIds.includes(a.id)),
    [agents, checkedIds],
  );
  const deleteLocked = phase === "running" || agents.length <= 1;
  const deleteNote =
    phase === "running"
      ? "Tombol hapus nonaktif selama misi berjalan agar antrean misi tidak berubah di tengah jalan."
      : agents.length <= 1
        ? "Minimal 1 agen harus tersisa di roster."
        : null;
  const bulkWouldDeleteAll =
    checkedAgents.length > 0 && checkedAgents.length >= agents.length;

  useEffect(() => {
    const el = selectAllRef.current;
    if (el) {
      el.indeterminate =
        checkedAgents.length > 0 && checkedAgents.length < agents.length;
    }
  }, [checkedAgents.length, agents.length]);

  function openDelete(agent: Agent, el: HTMLElement | null) {
    triggerRef.current = el;
    setDeleteError("");
    setDeleteTarget(agent);
  }

  const plazaAgents: PlazaAgent[] = useMemo(
    () =>
      agents.map((a) => ({
        id: a.id,
        name: a.model,
        role: a.role,
        color: a.color,
        charKey: a.charKey,
        active: a.active,
      })),
    [agents],
  );

  const doneIds = useMemo(
    () => liveSteps.filter((s) => s.status === "done").map((s) => s.agentId),
    [liveSteps],
  );

  // Timer durasi nyata saat misi berjalan.
  useEffect(() => {
    if (phase !== "running") return;
    const iv = setInterval(() => {
      setElapsedMs(performance.now() - startRef.current);
    }, 100);
    return () => clearInterval(iv);
  }, [phase]);

  // Log selalu gulir ke entri terbaru.
  useEffect(() => {
    const box = logBoxRef.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [log]);

  // Batalkan run saat komponen dilepas.
  useEffect(() => {
    return () => {
      runIdRef.current += 1;
    };
  }, []);

  const pushLog = (text: string) =>
    setLog((prev) => [...prev.slice(-79), { time: nowTime(), text }]);

  async function runMission() {
    if (phase === "running" || saveRunMut.isPending) return;
    const text = mission.trim();
    if (!text) {
      setMissionError("Tulis dulu misinya, lalu jalankan.");
      return;
    }
    if (activeAgents.length === 0) {
      setMissionError("Aktifkan minimal 1 agen di roster untuk menjalankan misi.");
      return;
    }
    setMissionError("");
    const queue = activeAgents;
    const myRun = runIdRef.current + 1;
    runIdRef.current = myRun;
    const alive = () => runIdRef.current === myRun;

    setLiveSteps([]);
    setRunTotal(queue.length);
    setLog([]);
    setFinalSynthesis(null);
    setRunToSave(null);
    saveRunMut.reset();
    setCopied(false);
    setCopyError("");
    setElapsedMs(0);
    startRef.current = performance.now();
    setPhase("running");
    pushLog(`Misi dimulai dengan ${queue.length} agen aktif.`);

    const headlines: string[] = [];
    const steps: LiveStep[] = [];

    for (let i = 0; i < queue.length; i++) {
      const agent = queue[i];
      if (!agent) break;
      if (!alive()) return;
      const label = `${agent.provider} · ${agent.model}`;
      setStageId(agent.id);
      setBubble(BUBBLES[agent.role] ?? "Giliran saya berkontribusi.");
      const thinking: LiveStep = {
        agentId: agent.id,
        provider: agent.provider,
        model: agent.model,
        label,
        role: agent.role,
        color: agent.color,
        charKey: agent.charKey,
        headline: "",
        text: "",
        status: "thinking",
      };
      steps.push(thinking);
      setLiveSteps([...steps]);
      pushLog(`${label} (${agent.role}) berjalan ke mejanya, duduk, dan mulai mengetik…`);
      await sleep(reducedMotion ? 500 : 1300 + (i % 3) * 300);
      if (!alive()) return;

      const draft = buildContribution(agent.role, text, headlines);
      const done: LiveStep = { ...thinking, ...draft, status: "done" };
      steps[i] = done;
      setLiveSteps([...steps]);
      headlines.push(`${label} — ${draft.headline}`);
      pushLog(`${label} selesai: ${draft.headline}.`);
      setBubble(null);
      await sleep(reducedMotion ? 150 : 450);
      if (!alive()) return;
    }

    const duration = performance.now() - startRef.current;
    setElapsedMs(duration);
    const synthesis = buildSynthesis(text, headlines);
    setFinalSynthesis(synthesis);
    setStageId(null);
    setBubble(null);
    setPhase("done");
    pushLog(`Misi selesai dalam ${formatDuration(duration)}.`);
    const completedRun: SaveRunArgs = {
      runKey: crypto.randomUUID(),
      mission: text,
      synthesis,
      durationMs: Math.round(duration),
      agentsUsed: queue.map((a) => ({ provider: a.provider, model: a.model, role: a.role })),
      steps: steps.map(({ provider, model, role, text }) => ({ provider, model, role, text })),
    };
    setRunToSave(completedRun);
    saveRunMut.mutate(completedRun);
  }

  function stopMission() {
    runIdRef.current += 1;
    setPhase("stopped");
    setStageId(null);
    setBubble(null);
    setLiveSteps((prev) =>
      prev.map((s) => (s.status === "thinking" ? { ...s, status: "done", headline: "Dihentikan", text: "Langkah ini dihentikan sebelum selesai." } : s)),
    );
    pushLog("Misi dihentikan oleh pengguna. Hasil parsial tidak disimpan ke Riwayat.");
  }

  async function copySynthesis() {
    if (!finalSynthesis) return;
    setCopyError("");
    let ok = false;
    try {
      await navigator.clipboard.writeText(finalSynthesis);
      ok = true;
    } catch {
      try {
        const ta = document.createElement("textarea");
        ta.value = finalSynthesis;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand("copy");
        document.body.removeChild(ta);
      } catch {
        ok = false;
      }
    }
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } else {
      setCopyError(
        "Gagal menyalin otomatis. Tekan dan tahan teks hasil akhir di atas untuk menyalinnya secara manual.",
      );
    }
  }

  const doneCount = liveSteps.filter((s) => s.status === "done").length;
  const totalSteps = phase === "idle" ? activeAgents.length : runTotal || activeAgents.length;
  const progressPct = totalSteps > 0 ? Math.round((doneCount / totalSteps) * 100) : 0;
  const runs = runsQuery.data?.runs ?? [];
  const detailRun = runs.find((r) => r.id === detailRunId) ?? null;

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <header className="pt-safe px-4 pb-2 pt-4 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="font-pixel text-[10px] leading-relaxed text-[var(--accent)] sm:text-[11px]">
              SPACE 3D AGEN
            </p>
            <h1 className="mt-2 font-display text-2xl font-bold leading-tight sm:text-3xl">
              Ruang Kendali Misi Multi-Agent
            </h1>
          </div>
          <p className="font-mono text-sm text-[var(--dim-on-dark)]" aria-live="polite">
            {agents.length} agen · {activeAgents.length} aktif
          </p>
        </div>
      </header>

      <main className="grid grid-cols-1 items-start gap-4 px-4 pb-10 sm:px-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <section aria-labelledby="mission-deck-title" className="mission-deck order-1">
          <div className="mission-deck-header">
            <div>
              <p className="deck-eyebrow">01 <span aria-hidden="true">/</span> Simulasi lokal</p>
              <h2 id="mission-deck-title" className="font-display text-2xl font-bold">Mission Deck</h2>
            </div>
            <div className="deck-palette" role="radiogroup" aria-label="Palet Mission Deck">
              {DECK_THEME_IDS.map((id) => {
                const option = DECK_THEMES[id];
                return (
                  <label key={id} className="cursor-pointer">
                    <input
                      type="radio"
                      name="deck-theme"
                      value={id}
                      checked={theme === id}
                      onChange={() => chooseTheme(id)}
                      className="peer sr-only"
                    />
                    <span className="deck-theme-option">
                      <span className="deck-swatch" style={{ backgroundColor: option.background }} aria-hidden="true" />
                      {option.name}
                    </span>
                  </label>
                );
              })}
            </div>
            {themeError && <p className="basis-full text-sm text-[#ffb4a8]" role="alert">{themeError}</p>}
          </div>
          <div className={`deck-viewport${webglError ? " deck-viewport-fallback" : ""}`}>
            {webglError ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
                <Icon d={I.cube} size={34} />
                <p className="max-w-md text-base font-semibold text-[var(--text)]">{webglError}</p>
                <p className="max-w-md text-sm text-[var(--dim-on-dark)]">
                  Semua fungsi misi tetap jalan: pilih agen dari daftar di bawah atau dari panel Roster.
                </p>
                <div className="mt-2 flex max-w-full flex-wrap justify-center gap-2">
                  {agents.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => setSelectedId(a.id)}
                      className="flex min-h-11 items-center gap-2 rounded-md border border-[var(--border-dark)] bg-[var(--bg)] px-2.5 text-sm font-semibold text-[var(--text)]"
                      aria-pressed={selectedId === a.id}
                    >
                      <img src={characterDataUrl(a.charKey, a.color)} alt="" width={26} height={26} className="pixel-img" />
                      {a.model}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <Plaza3D
                agents={plazaAgents}
                theme={theme}
                selectedId={selectedId}
                workingId={phase === "running" ? stageId : null}
                doneIds={doneIds}
                running={phase === "running"}
                bubble={bubble}
                ambientPaused={ambientPaused}
                reducedMotion={reducedMotion}
                cameraResetNonce={cameraResetNonce}
                onSelect={(id) => setSelectedId(id)}
                onError={(msg) => setWebglError(msg)}
                onStatuses={setAgentStatuses}
                onLabelsHidden={setHiddenLabels}
              />
            )}
          </div>
          {!webglError && (
            <div className="mission-deck-footer">
              <div className="min-w-0 text-xs text-[var(--dim-on-dark)]">
                {stageAgent && phase === "running" ? (
                  <p className="text-[var(--accent)]">Sedang bekerja: {stageAgent.model}</p>
                ) : (
                  <p>Seret untuk memutar · Gulir atau cubit untuk zoom · Ketuk agen untuk memilih</p>
                )}
                {hiddenLabels > 0 && (
                  <p role="status" className="mt-1">{hiddenLabels} label bertumpuk. Putar atau zoom untuk melihatnya.</p>
                )}
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                <button type="button" onClick={() => setCameraResetNonce((n) => n + 1)} className="deck-control">
                  Reset Kamera
                </button>
                <button type="button" aria-pressed={ambientPaused} onClick={() => setAmbientPaused((v) => !v)} className="deck-control">
                  <span className="sr-only">{ambientPaused ? "Lanjutkan Animasi Santai" : "Jeda Animasi Santai"}</span>
                  <span aria-hidden="true">{ambientPaused ? "Lanjutkan" : "Jeda animasi"}</span>
                </button>
              </div>
            </div>
          )}
        </section>

        {/* ===== Kolom kanan: Misi, Roster, Hasil, Riwayat ===== */}
        <div className="order-2 flex min-w-0 flex-col gap-4 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          {/* Misi */}
          <section aria-label="Misi" className={panelCls}>
            <PanelTitle>Misi</PanelTitle>
            <label htmlFor="misi" className={labelCls}>
              Tulis misi untuk tim agen
            </label>
            <textarea
              id="misi"
              className={inputCls}
              rows={4}
              maxLength={MAX_MISSION_LENGTH}
              placeholder="cth. Rancang rencana peluncuran produk minuman herbal untuk pasar anak muda…"
              value={mission}
              onChange={(e) => setMission(e.target.value)}
              disabled={phase === "running"}
            />
            <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Preset misi">
              {MISSION_PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  disabled={phase === "running"}
                  className="inline-flex min-h-9 items-center rounded-full border border-[var(--ink)] px-3 text-sm font-semibold disabled:opacity-40"
                  onClick={() => {
                    setMission(p.text);
                    setMissionError("");
                  }}
                >
                  {p.label}
                </button>
              ))}
            </div>
            {missionError && (
              <p className="mt-2 text-sm font-semibold text-[var(--danger)]" role="alert">
                {missionError}
              </p>
            )}
            {phase === "running" ? (
              <button
                type="button"
                onClick={stopMission}
                className="mt-4 flex w-full items-center justify-center gap-2 rounded-md border-2 border-[var(--danger)] px-4 font-display text-base font-bold text-[var(--danger)]"
              >
                <Icon d={I.stop} size={17} /> Berhenti
              </button>
            ) : (
              <button
                type="button"
                onClick={runMission}
                disabled={activeAgents.length === 0 || saveRunMut.isPending}
                className="mt-4 flex w-full items-center justify-center gap-2 rounded-md bg-[var(--accent)] px-4 font-display text-base font-bold text-[var(--accent-ink)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Icon d={I.play} size={17} /> Jalankan Misi
              </button>
            )}
            <p className="mt-2 text-center text-xs font-medium text-[var(--dim)]">
              Simulasi orkestrasi lokal — bukan panggilan API provider.
            </p>
            {(phase === "running" || phase === "done" || phase === "stopped") && (
              <div className="mt-3" aria-live="polite">
                <div
                  className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--surface-2)]"
                  role="progressbar"
                  aria-valuenow={progressPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="Kemajuan langkah misi"
                >
                  <div
                    className="h-full bg-[var(--accent)] transition-[width] duration-500"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                <p className="mt-1.5 font-mono text-xs text-[var(--ink-soft)]">
                  Langkah {doneCount}/{totalSteps} selesai · Durasi {formatDuration(elapsedMs)}
                  {phase === "stopped" ? " · Dihentikan" : ""}
                </p>
              </div>
            )}
          </section>

          {/* Roster */}
          <section aria-label="Roster agen" className={panelCls}>
            <PanelTitle
              right={
                confirmReset ? (
                  <span className="flex items-center gap-1.5">
                    <button
                      type="button"
                      className="inline-flex min-h-9 items-center rounded-md bg-[var(--danger)] px-2.5 text-xs font-bold text-white"
                      onClick={() => resetMut.mutate()}
                    >
                      Yakin reset
                    </button>
                    <button
                      type="button"
                      className="inline-flex min-h-9 items-center rounded-md border border-[var(--ink)] px-2.5 text-xs font-semibold"
                      onClick={() => setConfirmReset(false)}
                    >
                      Batal
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-[var(--ink)] px-2.5 text-xs font-semibold"
                    onClick={() => setConfirmReset(true)}
                  >
                    <Icon d={I.reset} size={14} /> Reset roster
                  </button>
                )
              }
            >
              Roster Agen
            </PanelTitle>

            {(updateMut.error || addMut.error || resetMut.error) && (
              <p role="alert" className="mb-2 text-sm text-[var(--danger)]">
                {(updateMut.error ?? addMut.error ?? resetMut.error)?.message}
              </p>
            )}

            {agentsQuery.isPending ? (
              <p className="text-sm text-[var(--dim)]">Memuat roster…</p>
            ) : agentsQuery.isError ? (
              <p className="text-sm font-semibold text-[var(--danger)]">
                Roster gagal dimuat. Coba muat ulang halaman.
              </p>
            ) : (
              <>
                <div className="mb-1 flex flex-wrap items-center gap-2">
                  <input
                    ref={selectAllRef}
                    id="pilih-semua-agen"
                    type="checkbox"
                    className="h-5 w-5 shrink-0 accent-[#1a1813]"
                    checked={
                      agents.length > 0 &&
                      checkedAgents.length === agents.length
                    }
                    disabled={phase === "running" || agents.length === 0}
                    onChange={(e) =>
                      setCheckedIds(
                        e.target.checked ? agents.map((a) => a.id) : [],
                      )
                    }
                    aria-label="Pilih semua agen"
                  />
                  <label
                    htmlFor="pilih-semua-agen"
                    className="text-sm font-semibold"
                  >
                    Pilih semua
                  </label>
                  <span className="ml-auto font-mono text-xs text-[var(--dim)]">
                    {checkedAgents.length > 0
                      ? `${checkedAgents.length} terpilih`
                      : `${agents.length} agen`}
                  </span>
                </div>
                {checkedAgents.length > 0 && (
                  <div className="mb-2 flex flex-wrap items-center gap-2 rounded-md bg-[var(--ink)] px-3 py-2 text-[var(--text)]">
                    <span className="text-sm font-bold" role="status">
                      {checkedAgents.length} agen terpilih
                    </span>
                    <span className="ml-auto flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={phase === "running"}
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-md bg-[var(--danger)] px-3 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-40"
                        onClick={(e) => {
                          triggerRef.current = e.currentTarget;
                          setDeleteError("");
                          setBulkConfirmOpen(true);
                        }}
                      >
                        <Icon d={I.trash} size={15} /> Hapus yang dipilih
                      </button>
                      <button
                        type="button"
                        className="inline-flex items-center rounded-md border border-[var(--text)] px-3 text-sm font-semibold"
                        onClick={() => setCheckedIds([])}
                      >
                        Batalkan pilihan
                      </button>
                    </span>
                  </div>
                )}
                {deleteNote && (
                  <p className="mb-2 text-xs font-medium text-[var(--dim)]">
                    {deleteNote}
                  </p>
                )}
                {deleteError && (
                  <p
                    className="mb-2 text-sm font-semibold text-[var(--danger)]"
                    role="alert"
                  >
                    {deleteError}
                  </p>
                )}
              <ul className="divide-y divide-[var(--border)]">
                {agents.map((a) => {
                  const isSel = selectedId === a.id;
                  const isStage = stageId === a.id;
                  return (
                    <li
                      key={a.id}
                      className={`rounded-md px-1.5 py-1.5 ${
                        isSel ? "bg-[var(--surface-2)]" : ""
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="checkbox"
                        className="h-5 w-5 shrink-0 accent-[#1a1813]"
                        checked={checkedIds.includes(a.id)}
                        disabled={phase === "running"}
                        onChange={(e) =>
                          setCheckedIds((prev) =>
                            e.target.checked
                              ? [...prev, a.id]
                              : prev.filter((x) => x !== a.id),
                          )
                        }
                        aria-label={`Pilih ${a.provider} ${a.model} untuk hapus massal`}
                      />
                      <button
                        type="button"
                        onClick={() => setSelectedId(isSel ? null : a.id)}
                        aria-pressed={isSel}
                        aria-label={`Pilih agen ${a.provider} ${a.model}, role ${a.role}`}
                        className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                      >
                        <span className="relative shrink-0">
                          <img
                            src={characterDataUrl(a.charKey, a.color)}
                            alt=""
                            width={40}
                            height={40}
                            className="pixel-img rounded-md border border-[var(--border)] bg-[var(--ground-2)]"
                            style={{ opacity: a.active ? 1 : 0.45 }}
                          />
                          {a.active && (
                            <span
                              className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full border border-[var(--surface)] bg-[var(--accent)]"
                              aria-hidden="true"
                            />
                          )}
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-bold leading-tight">
                            {a.provider} · {a.model}
                          </span>
                          <span className="block truncate text-xs font-medium text-[var(--dim)]">
                            {a.role}
                            {a.isCustom ? " · kustom" : ""}
                          </span>
                          <span className="block truncate text-xs font-semibold text-[var(--ink-soft)]">
                            {!a.active
                              ? "Nonaktif"
                              : phase === "running"
                                ? isStage
                                  ? "Bekerja — mengetik"
                                  : doneIds.includes(a.id)
                                    ? "Selesai"
                                    : "Menunggu giliran"
                                : (agentStatuses[a.id] ?? "Santai")}
                          </span>
                        </span>
                      </button>
                      <div className="flex items-center gap-2 max-sm:basis-full max-sm:justify-end">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={a.active}
                        aria-label={`${a.active ? "Nonaktifkan" : "Aktifkan"} ${a.provider} ${a.model}`}
                        onClick={() => updateMut.mutate({ id: a.id, active: !a.active })}
                        className={`relative h-7 w-12 shrink-0 rounded-full border transition-colors ${
                          a.active
                            ? "border-[var(--ink)] bg-[var(--accent)]"
                            : "border-[var(--border)] bg-[var(--surface-2)]"
                        }`}
                      >
                        <span
                          className={`absolute top-1/2 h-5 w-5 -translate-y-1/2 rounded-full bg-[var(--ink)] transition-[left] ${
                            a.active ? "left-6" : "left-1 bg-[var(--dim)]"
                          }`}
                        />
                      </button>
                      <button
                        type="button"
                        disabled={deleteLocked}
                        aria-label={`Hapus ${shortName(a.model)}`}
                        data-hapus-roster
                        title={
                          deleteLocked
                            ? phase === "running"
                              ? "Nonaktif selama misi berjalan"
                              : "Minimal 1 agen harus tersisa"
                            : undefined
                        }
                        onClick={(e) => openDelete(a, e.currentTarget)}
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-[var(--danger)] px-3 text-sm font-semibold text-[var(--danger)] disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Icon d={I.trash} size={15} /> Hapus
                      </button>
                      </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
              </>
            )}

            {selectedAgent && (
              <AgentEditor
                key={selectedAgent.id}
                agent={selectedAgent}
                onUpdate={(patch) => updateMut.mutate(patch)}
                onRequestDelete={(agent, el) => openDelete(agent, el)}
                deleteDisabled={deleteLocked}
                deleteNote={deleteNote}
              />
            )}

            {agents.length >= MAX_ROSTER_AGENTS ? (
              <p className="mt-3 text-sm text-[var(--dim)]">Kapasitas kantor {MAX_ROSTER_AGENTS} agen.</p>
            ) : showAdd ? (
              <AddAgentForm
                pending={addMut.isPending}
                onCancel={() => setShowAdd(false)}
                onAdd={(a) => addMut.mutate(a)}
              />
            ) : (
              <button
                type="button"
                className="mt-3 inline-flex items-center gap-1.5 rounded-md border border-dashed border-[var(--ink)] px-3 text-sm font-semibold"
                onClick={() => setShowAdd(true)}
              >
                <Icon d={I.plus} size={15} /> Tambah agen kustom
              </button>
            )}
          </section>

          {/* Hasil Akhir */}
          <section aria-label="Hasil akhir" className={panelCls}>
            <PanelTitle
              right={
                finalSynthesis ? (
                  <button
                    type="button"
                    onClick={copySynthesis}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-[var(--ink)] px-2.5 text-xs font-semibold"
                  >
                    <Icon d={copied ? I.check : I.copy} size={14} />
                    {copied ? "Tersalin" : "Salin"}
                  </button>
                ) : undefined
              }
            >
              Hasil Akhir
            </PanelTitle>
            {finalSynthesis ? (
              <div className="spring-in">
                <p className="whitespace-pre-wrap text-sm leading-relaxed">{finalSynthesis}</p>
                <p className="mt-3 font-mono text-xs text-[var(--dim)]">
                  {finalSynthesis.length.toLocaleString("id-ID")} karakter
                  {saveRunMut.isPending && " · Menyimpan ke Riwayat…"}
                  {saveRunMut.isSuccess && " · Tersimpan di Riwayat"}
                </p>
                {saveRunMut.isError && runToSave && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <p className="text-sm text-[var(--danger)]" role="alert">
                      Hasil belum tersimpan. {saveRunMut.error.message}
                    </p>
                    <button
                      type="button"
                      onClick={() => saveRunMut.mutate(runToSave)}
                      className="rounded-md border border-[var(--ink)] px-3 text-sm font-semibold"
                    >
                      Coba simpan lagi
                    </button>
                  </div>
                )}
                {copied && (
                  <p className="mt-2 text-sm font-semibold text-[var(--ink-soft)]" role="status">
                    Hasil akhir tersalin ke clipboard.
                  </p>
                )}
                {copyError && (
                  <p className="mt-2 text-sm font-semibold text-[var(--danger)]" role="alert">
                    {copyError}
                  </p>
                )}
              </div>
            ) : phase === "stopped" ? (
              <p className="text-sm text-[var(--ink-soft)]">
                Misi dihentikan sebelum selesai, jadi belum ada hasil akhir. Kontribusi yang sempat
                masuk bisa dibaca di panel Kontribusi Agen.
              </p>
            ) : (
              <p className="text-sm text-[var(--ink-soft)]">
                  Ringkasan kontribusi semua agen aktif muncul setelah misi selesai.
              </p>
            )}
          </section>

          {/* Riwayat */}
          <section aria-label="Riwayat misi" className={panelCls}>
            <PanelTitle>Riwayat Misi</PanelTitle>
            {runsQuery.isPending ? (
              <p className="text-sm text-[var(--dim)]">Memuat riwayat…</p>
            ) : runsQuery.isError ? (
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm text-[var(--danger)]" role="alert">Riwayat gagal dimuat.</p>
                <button type="button" className="rounded-md border px-3 text-sm" onClick={() => void runsQuery.refetch()}>
                  Muat ulang riwayat
                </button>
              </div>
            ) : runs.length === 0 ? (
              <div>
                <p className="text-sm text-[var(--ink-soft)]">
                  Belum ada misi yang dijalankan, jadi riwayat masih kosong.
                </p>
                <p className="mt-1 text-sm text-[var(--ink-soft)]">
                  Langkah berikutnya: tulis misi di panel Misi, lalu tekan Jalankan Misi — hasilnya
                  tersimpan di sini otomatis.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-[var(--border)]">
                {runs.map((r) => (
                  <li key={r.id} className="py-2.5">
                    <p className="text-sm font-bold leading-snug">{r.mission}</p>
                    <p className="mt-0.5 font-mono text-xs text-[var(--dim)]">
                      {formatDate(r.createdAt)} · {r.agentCount} agen · {formatDuration(r.durationMs)}
                    </p>
                    <div className="mt-1.5 flex flex-wrap gap-2">
                      <button
                        type="button"
                        className="inline-flex min-h-9 items-center gap-1 rounded-md border border-[var(--ink)] px-2.5 text-xs font-semibold"
                        aria-expanded={detailRunId === r.id}
                        onClick={() => setDetailRunId(detailRunId === r.id ? null : r.id)}
                      >
                        <Icon d={I.chevron} size={13} /> Detail
                      </button>
                      <button
                        type="button"
                        className="inline-flex min-h-9 items-center gap-1 rounded-md border border-[var(--danger)] px-2.5 text-xs font-semibold text-[var(--danger)]"
                        aria-label={`Hapus riwayat misi ${r.mission}`}
                        onClick={() => deleteRunMut.mutate(r.id)}
                      >
                        <Icon d={I.trash} size={13} /> Hapus
                      </button>
                    </div>
                    {detailRunId === r.id && detailRun && (
                      <div className="spring-in mt-2 rounded-md bg-[var(--surface-2)] p-3">
                        <p className="text-xs font-bold uppercase tracking-wide text-[var(--ink-soft)]">
                          Agen yang dipakai
                        </p>
                        <p className="mt-1 text-sm">
                          {detailRun.agentsUsed
                            .map((a) => `${a.provider} · ${a.model} (${a.role})`)
                            .join("; ")}
                        </p>
                        {detailRun.steps.map((s, i) => (
                          <div key={i} className="mt-3">
                            <p className="text-sm font-bold">
                              {s.provider} · {s.model} — {s.role}
                            </p>
                            <p className="mt-0.5 whitespace-pre-wrap text-sm leading-relaxed">
                              {s.text}
                            </p>
                          </div>
                        ))}
                        <p className="mt-3 border-t border-[var(--border)] pt-2 text-xs font-bold uppercase tracking-wide text-[var(--ink-soft)]">
                          Sintesis akhir
                        </p>
                        <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed">
                          {detailRun.synthesis}
                        </p>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {/* ===== Kolom kiri bawah: Kontribusi + Log ===== */}
        <div className="order-3 flex min-w-0 flex-col gap-4 lg:col-start-1 lg:row-start-2">
          <section aria-label="Kontribusi agen" className={panelCls}>
            <PanelTitle>Kontribusi Agen</PanelTitle>
            {liveSteps.length === 0 ? (
              <p className="text-sm text-[var(--ink-soft)]">
                Saat misi berjalan, tiap agen aktif berjalan ke mejanya di kantor 3D, duduk, dan
                mengetik sambil menyumbang bagian sesuai role-nya di sini — koordinator membuka
                dengan rencana, lalu peneliti, penalar, programmer, penulis, spesialis bahasa,
                pengkritik, dan editor menutup dengan sintesis. Di luar misi, mereka santai:
                ngopi, main game, atau ngobrol di kantor.
              </p>
            ) : (
              <ol className="flex flex-col gap-3">
                {liveSteps.map((s) => (
                  <li
                    key={s.agentId}
                    className="log-in rounded-lg border border-[var(--border)] bg-white/50 p-3"
                  >
                    <div className="flex items-center gap-2.5">
                      <img
                        src={characterDataUrl(s.charKey, s.color)}
                        alt=""
                        width={34}
                        height={34}
                        className="pixel-img rounded-md border border-[var(--border)] bg-[var(--ground-2)]"
                      />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold leading-tight">{s.label}</p>
                        <p className="text-xs font-medium text-[var(--dim)]">{s.role}</p>
                      </div>
                      {s.status === "thinking" && (
                        <span className="ml-auto flex items-center gap-1 font-mono text-xs text-[var(--ink-soft)]">
                          <span className="thinking-dot inline-block h-2 w-2 rounded-full bg-[var(--ink)]" />
                          berpikir…
                        </span>
                      )}
                    </div>
                    {s.status === "done" && (
                      <div className="mt-2">
                        <p className="text-sm font-bold">{s.headline}</p>
                        <p className="mt-0.5 whitespace-pre-wrap text-sm leading-relaxed">
                          {s.text}
                        </p>
                      </div>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </section>

          <section
            aria-label="Log misi"
            className="rounded-[10px] border border-[var(--border-dark)] bg-[var(--ground-2)] p-4 shadow-[0_12px_32px_rgba(0,0,0,0.35)] sm:p-5"
          >
            <h2 className="mb-3 flex items-center gap-2 font-display text-lg font-semibold text-[var(--text)]">
              <span className="inline-block h-2.5 w-2.5 bg-[var(--accent)]" aria-hidden="true" />
              Log Misi
            </h2>
            <div
              ref={logBoxRef}
              className="max-h-56 overflow-y-auto pr-1 font-mono text-xs leading-relaxed text-[var(--dim-on-dark)]"
              aria-live="polite"
            >
              {log.length === 0 ? (
                <p>Log masih kosong. Entri berwaktu nyata akan muncul di sini selama misi berjalan.</p>
              ) : (
                log.map((e, i) => (
                  <p key={i} className="log-in">
                    <span className="text-[var(--accent)]">[{e.time}]</span> {e.text}
                  </p>
                ))
              )}
            </div>
          </section>
        </div>
      </main>

      {deleteTarget && (
        <ConfirmDialog
          title="Hapus agen ini?"
          confirmLabel="Hapus agen"
          pending={deleteMut.isPending}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={() =>
            deleteMut.mutate({
              id: deleteTarget.id,
              name: `${deleteTarget.provider} · ${deleteTarget.model}`,
            })
          }
          getRestoreTarget={() => triggerRef.current}
        >
          <p>
            <strong className="text-[var(--ink)]">
              {shortName(deleteTarget.model)}
            </strong>{" "}
            — {deleteTarget.provider} · {deleteTarget.model}, role{" "}
            {deleteTarget.role}.
          </p>
          <p className="mt-2">
            Agen ini akan hilang dari roster dan dari ruangan 3D. Riwayat misi
            yang sudah tersimpan tidak ikut terhapus.
          </p>
          <p className="mt-2">
            {deleteTarget.isCustom
              ? "Agen kustom yang dihapus hilang permanen dan harus ditambah ulang bila dibutuhkan lagi."
              : "Agen bawaan bisa dikembalikan kapan saja lewat tombol Reset Roster."}
          </p>
        </ConfirmDialog>
      )}

      {bulkConfirmOpen && (
        <ConfirmDialog
          title={`Hapus ${checkedAgents.length} agen?`}
          confirmLabel={`Hapus ${checkedAgents.length} agen`}
          pending={bulkDeleteMut.isPending}
          confirmDisabled={bulkWouldDeleteAll}
          onCancel={() => setBulkConfirmOpen(false)}
          onConfirm={() =>
            bulkDeleteMut.mutate({
              ids: checkedAgents.map((a) => a.id),
              names: checkedAgents.map((a) => shortName(a.model)).join(", "),
            })
          }
          getRestoreTarget={() => triggerRef.current}
        >
          {bulkWouldDeleteAll ? (
            <p>
              Pilihan ini mencakup semua agen di roster. Minimal 1 agen harus
              tersisa, jadi penghapusan ini tidak bisa dilanjutkan — batalkan
              pilihan salah satu agen terlebih dahulu.
            </p>
          ) : (
            <>
              <p>Agen berikut akan hilang dari roster dan dari ruangan 3D:</p>
              <ul className="mt-2 list-disc space-y-0.5 pl-5">
                {checkedAgents.map((a) => (
                  <li key={a.id}>
                    <strong className="text-[var(--ink)]">
                      {shortName(a.model)}
                    </strong>{" "}
                    — {a.provider} · {a.model}, role {a.role}
                  </li>
                ))}
              </ul>
              <p className="mt-2">
                Riwayat misi yang sudah tersimpan tidak ikut terhapus. Agen
                bawaan bisa dikembalikan lewat Reset Roster; agen kustom hilang
                permanen.
              </p>
            </>
          )}
        </ConfirmDialog>
      )}
    </div>
  );
}
