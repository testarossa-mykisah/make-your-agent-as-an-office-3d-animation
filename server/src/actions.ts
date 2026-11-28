// Actions for Space 3D Agen: roster agen (provider + model + role) dan
// riwayat misi. Misi sendiri adalah simulasi orkestrasi lokal di klien;
// server hanya menyimpan roster dan hasil yang disimpan pengguna.

import { z } from "zod";
import { asc, count, desc, eq, inArray } from "drizzle-orm";
import {
  MAX_INSTRUCTION_LENGTH, MAX_MISSION_LENGTH, MAX_MODEL_LENGTH,
  MAX_PROVIDER_LENGTH, MAX_ROSTER_AGENTS, MAX_STRENGTH_LENGTH,
} from "../../shared/limits";
import type { OfficeDatabase } from "./database";
import * as schema from "./schema";

export class ActionError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

function defineAction<Request extends z.ZodType, Result extends z.ZodType>(definition: {
  description: string;
  request: Request;
  response: Result;
  handler: (db: OfficeDatabase, input: z.output<Request>) => z.output<Result> | Promise<z.output<Result>>;
}) {
  return {
    request: definition.request,
    response: definition.response,
    async execute(db: OfficeDatabase, input: unknown) {
      const parsed = definition.request.safeParse(input);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        const field = issue?.path.join(".");
        throw new ActionError(field ? `Masukan tidak valid pada ${field}.` : "Masukan tidak valid.");
      }
      return definition.response.parse(await definition.handler(db, parsed.data));
    },
  };
}

export const ROLES = [
  "Koordinator Misi",
  "Peneliti",
  "Penalar Logika",
  "Programmer",
  "Penulis dan Perencana",
  "Spesialis Multibahasa",
  "Pengkritik",
  "Editor dan Peringkas",
  "Perancang",
] as const;

const roleSchema = z.enum(ROLES);

interface DefaultAgent {
  provider: string;
  model: string;
  role: (typeof ROLES)[number];
  strength: string;
  color: string;
  charKey: string;
}

const DEFAULT_AGENTS: DefaultAgent[] = [
  {
    provider: "OpenAI",
    model: "GPT-6.2 Astra",
    role: "Koordinator Misi",
    strength:
      "Memecah tujuan besar menjadi langkah kerja yang jelas dan membagi tugas ke agen lain.",
    color: "#37C978",
    charKey: "robot",
  },
  {
    provider: "Anthropic",
    model: "Claude Fable 5.2",
    role: "Programmer",
    strength:
      "Menulis dan memeriksa kode dengan hati-hati, termasuk penjelasan langkahnya.",
    color: "#E8833A",
    charKey: "book",
  },
  {
    provider: "Google",
    model: "Gemini 4 Neon",
    role: "Peneliti",
    strength:
      "Menyusun pertanyaan riset yang tajam dan memetakan hal yang perlu diverifikasi.",
    color: "#4C8DFF",
    charKey: "star",
  },
];

const CUSTOM_COLORS = [
  "#7BD88F",
  "#6EC1FF",
  "#FFA8A8",
  "#FFD93D",
  "#C39BFF",
  "#5EEAD4",
  "#FCA5A5",
  "#A5B4FC",
];
const CUSTOM_CHARS = ["robot", "star", "spark", "visor", "book", "scarf", "wind", "whale"];

const agentOut = z.object({
  id: z.number(),
  provider: z.string(),
  model: z.string(),
  role: z.string(),
  instruction: z.string(),
  strength: z.string(),
  color: z.string(),
  charKey: z.string(),
  active: z.boolean(),
  isCustom: z.boolean(),
  sortOrder: z.number(),
});

type AgentRow = typeof schema.agents.$inferSelect;

function toAgentOut(row: AgentRow): z.infer<typeof agentOut> {
  return {
    id: row.id,
    provider: row.provider,
    model: row.model,
    role: row.role,
    instruction: row.instruction,
    strength: row.strength,
    color: row.color,
    charKey: row.charKey,
    active: row.active === 1,
    isCustom: row.isCustom === 1,
    sortOrder: row.sortOrder,
  };
}

const okResponse = z.object({ ok: z.literal(true) });

export const SCENE_THEMES = ["fuji", "burj", "space"] as const;
const sceneThemeSchema = z.enum(SCENE_THEMES);
const THEME_KEY = "scene_theme";

function defaultAgentRows() {
  const createdAt = new Date();
  return DEFAULT_AGENTS.map((agent, sortOrder) => ({ ...agent, sortOrder, createdAt }));
}

function deleteRosterAgents(db: OfficeDatabase, ids: number[]): number {
  return db.transaction((tx) => {
    const all = tx.select({ id: schema.agents.id }).from(schema.agents).all();
    const requested = new Set(ids);
    const targets = all.filter(({ id }) => requested.has(id)).map(({ id }) => id);
    if (targets.length === 0) throw new ActionError("Agen tidak ditemukan.", 404);
    if (targets.length === all.length) {
      throw new ActionError("Minimal 1 agen harus tersisa di roster.", 409);
    }
    tx.delete(schema.agents).where(inArray(schema.agents.id, targets)).run();
    return targets.length;
  }, { behavior: "immediate" });
}

export const Actions = {
  seedDefaults: defineAction({
    description:
      "Mengisi roster yang masih kosong dengan agen bawaan.",
    request: z.object({}),
    response: z.object({ seeded: z.boolean(), count: z.number() }),
    handler(db) {
      return db.transaction((tx) => {
        const existing = tx.select({ total: count() }).from(schema.agents).get()?.total ?? 0;
        if (existing > 0) return { seeded: false, count: existing };
        tx.insert(schema.agents).values(defaultAgentRows()).run();
        return { seeded: true, count: DEFAULT_AGENTS.length };
      }, { behavior: "immediate" });
    },
  }),

  listAgents: defineAction({
    description: "Mengambil seluruh roster agen, terurut sesuai urutan tampil.",
    request: z.object({}),
    response: z.object({ agents: z.array(agentOut) }),
    async handler(db) {
      const rows = await db
        .select()
        .from(schema.agents)
        .orderBy(asc(schema.agents.sortOrder), asc(schema.agents.id));
      return { agents: rows.map(toAgentOut) };
    },
  }),

  updateAgent: defineAction({
    description:
      "Memperbarui role, instruksi kustom, nama model, atau status aktif satu agen.",
    request: z.object({
      id: z.number().int().positive(),
      role: roleSchema.optional(),
      instruction: z.string().trim().max(MAX_INSTRUCTION_LENGTH).optional(),
      model: z.string().trim().min(1).max(MAX_MODEL_LENGTH).optional(),
      active: z.boolean().optional(),
    }),
    response: okResponse,
    handler: async (db, args): Promise<z.infer<typeof okResponse>> => {
      const patch: Partial<AgentRow> = {};
      if (args.role !== undefined) patch.role = args.role;
      if (args.instruction !== undefined) patch.instruction = args.instruction;
      if (args.model !== undefined) patch.model = args.model;
      if (args.active !== undefined) patch.active = args.active ? 1 : 0;
      if (Object.keys(patch).length > 0) {
        await db.update(schema.agents).set(patch).where(eq(schema.agents.id, args.id));
      }
      return { ok: true as const };
    },
  }),

  addAgent: defineAction({
    description: "Menambah agen kustom baru ke roster dengan provider, model, dan role pilihan pengguna.",
    request: z.object({
      provider: z.string().trim().min(1, "Provider wajib diisi").max(MAX_PROVIDER_LENGTH),
      model: z.string().trim().min(1, "Model wajib diisi").max(MAX_MODEL_LENGTH),
      role: roleSchema,
      instruction: z.string().trim().max(MAX_INSTRUCTION_LENGTH).default(""),
      strength: z.string().trim().max(MAX_STRENGTH_LENGTH).default(""),
    }),
    response: z.object({ id: z.number() }),
    handler(db, args) {
      return db.transaction((tx) => {
        const rows = tx.select({ isCustom: schema.agents.isCustom, sortOrder: schema.agents.sortOrder }).from(schema.agents).all();
        if (rows.length >= MAX_ROSTER_AGENTS) {
          throw new ActionError(`Roster maksimal ${MAX_ROSTER_AGENTS} agen.`, 409);
        }
        const customCount = rows.filter((r) => r.isCustom === 1).length;
        const maxSort = rows.reduce((m, r) => Math.max(m, r.sortOrder), -1);
        const inserted = tx.insert(schema.agents).values({
          ...args,
          color: CUSTOM_COLORS[customCount % CUSTOM_COLORS.length] ?? "#7BD88F",
          charKey: CUSTOM_CHARS[customCount % CUSTOM_CHARS.length] ?? "robot",
          active: 1,
          isCustom: 1,
          sortOrder: maxSort + 1,
        }).returning({ id: schema.agents.id }).get();
        if (!inserted) throw new Error("addAgent: insert returned no rows");
        return inserted;
      }, { behavior: "immediate" });
    },
  }),

  deleteAgent: defineAction({
    description:
      "Menghapus satu agen dari roster, bawaan maupun kustom. Minimal 1 agen harus tersisa; agen terakhir tidak bisa dihapus.",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    handler(db, args) {
      deleteRosterAgents(db, [args.id]);
      return { ok: true as const };
    },
  }),

  deleteAgents: defineAction({
    description:
      "Menghapus beberapa agen sekaligus dari roster. Menolak bila pilihan mencakup semua agen; minimal 1 agen harus tersisa.",
    request: z.object({
      ids: z.array(z.number().int().positive()).min(1).max(64),
    }),
    response: z.object({ deleted: z.number() }),
    handler(db, args) {
      return { deleted: deleteRosterAgents(db, args.ids) };
    },
  }),

  resetRoster: defineAction({
    description: "Mengembalikan roster ke agen bawaan serta menghapus agen kustom dan perubahan role.",
    request: z.object({}),
    response: okResponse,
    handler(db) {
      db.transaction((tx) => {
        tx.delete(schema.agents).run();
        tx.insert(schema.agents).values(defaultAgentRows()).run();
      }, { behavior: "immediate" });
      return { ok: true as const };
    },
  }),

  listRuns: defineAction({
    description: "Mengambil riwayat misi yang tersimpan, terbaru dulu.",
    request: z.object({
      limit: z.number().int().positive().max(50).default(30),
    }),
    response: z.object({
      runs: z.array(
        z.object({
          id: z.number(),
          mission: z.string(),
          synthesis: z.string(),
          agentsUsed: z.array(
            z.object({ provider: z.string(), model: z.string(), role: z.string() }),
          ),
          steps: z.array(
            z.object({
              provider: z.string(),
              model: z.string(),
              role: z.string(),
              text: z.string(),
            }),
          ),
          durationMs: z.number(),
          agentCount: z.number(),
          createdAt: z.string(),
        }),
      ),
    }),
    async handler(db, args) {
      const rows = await db
        .select()
        .from(schema.missionRuns)
        .orderBy(desc(schema.missionRuns.id))
        .limit(args.limit);
      return {
        runs: rows.map((row) => ({
          id: row.id,
          mission: row.mission,
          synthesis: row.synthesis,
          agentsUsed: JSON.parse(row.agentsUsed) as {
            provider: string;
            model: string;
            role: string;
          }[],
          steps: JSON.parse(row.steps) as {
            provider: string;
            model: string;
            role: string;
            text: string;
          }[],
          durationMs: row.durationMs,
          agentCount: row.agentCount,
          createdAt: row.createdAt.toISOString(),
        })),
      };
    },
  }),

  saveRun: defineAction({
    description: "Menyimpan satu hasil misi yang selesai ke riwayat.",
    request: z.object({
      runKey: z.uuid(),
      mission: z.string().trim().min(1).max(MAX_MISSION_LENGTH),
      synthesis: z.string().min(1).max(20000),
      durationMs: z.number().int().min(0).max(3600000),
      agentsUsed: z
        .array(
          z.object({
            provider: z.string().max(60),
            model: z.string().max(80),
            role: z.string().max(60),
          }),
        )
        .min(1)
        .max(24),
      steps: z
        .array(
          z.object({
            provider: z.string().max(60),
            model: z.string().max(80),
            role: z.string().max(60),
            text: z.string().max(6000),
          }),
        )
        .min(1)
        .max(24),
    }),
    response: z.object({ id: z.number() }),
    handler(db, args) {
      const result = db.insert(schema.missionRuns)
        .values({
          runKey: args.runKey,
          mission: args.mission,
          synthesis: args.synthesis,
          agentsUsed: JSON.stringify(args.agentsUsed),
          steps: JSON.stringify(args.steps),
          durationMs: args.durationMs,
          agentCount: args.agentsUsed.length,
        })
        .onConflictDoNothing({ target: schema.missionRuns.runKey })
        .returning({ id: schema.missionRuns.id }).get();
      if (result) return result;
      const existing = db.select({ id: schema.missionRuns.id }).from(schema.missionRuns)
        .where(eq(schema.missionRuns.runKey, args.runKey)).get();
      if (!existing) throw new Error("saveRun: insert returned no rows");
      return existing;
    },
  }),

  getTheme: defineAction({
    description:
      "Mengambil palet Mission Deck yang tersimpan; ID 'fuji' mewakili palet Embun bawaan.",
    request: z.object({}),
    response: z.object({ theme: sceneThemeSchema }),
    async handler(db) {
      const rows = await db
        .select()
        .from(schema.settings)
        .where(eq(schema.settings.key, THEME_KEY));
      const value = rows[0]?.value;
      const parsed = sceneThemeSchema.safeParse(value);
      return { theme: parsed.success ? parsed.data : ("fuji" as const) };
    },
  }),

  setTheme: defineAction({
    description:
      "Menyimpan palet Mission Deck (ID fuji, burj, atau space) agar tetap terpilih setelah reload.",
    request: z.object({ theme: sceneThemeSchema }),
    response: okResponse,
    handler: async (db, args): Promise<z.infer<typeof okResponse>> => {
      await db
        .insert(schema.settings)
        .values({ key: THEME_KEY, value: args.theme })
        .onConflictDoUpdate({
          target: schema.settings.key,
          set: { value: args.theme },
        });
      return { ok: true as const };
    },
  }),

  deleteRun: defineAction({
    description: "Menghapus satu entri riwayat misi.",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    handler: async (db, args): Promise<z.infer<typeof okResponse>> => {
      await db.delete(schema.missionRuns).where(eq(schema.missionRuns.id, args.id));
      return { ok: true as const };
    },
  }),
};
