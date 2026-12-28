import { Hono } from "hono"
import { getOrCreateUser } from "./utils.ts"
import z from "zod"
import {
  CreateGuildRequest,
  CreateGuildResponse,
  GetGuildRaidsResponse,
  GetGuildResponse,
  GetGuildsInResponse,
  GetMyGuildsResponse,
  Guild,
  GuildInfo,
  GuildInviteRequest,
  GuildInviteResponse,
  GuildMemberRequest,
  GuildMemberResponse,
  GuildRole,
  JoinGuildRequest,
  JoinGuildResponse,
  Raid,
} from "../shared/types.ts"
import { randomUUID } from "node:crypto"
import { beginWithTimeout, sql } from "./database.ts"
import { uuidSchema } from "./schemas.ts"
import { applyMemberChange, roleOf } from "./guild-roles.ts"
import { ContentfulStatusCode } from "hono/utils/http-status"

const app = new Hono()

app.post("/api/guild/create", async (c) => {
  const user = await getOrCreateUser(c)

  const request = z
    .object({
      name: z.string().max(40).min(1),
    })
    .safeParse(await c.req.json())

  if (!request.data) {
    const response: CreateGuildResponse = {
      error: {
        message: "Invalid request",
        issues: request.error.issues,
      },
      user,
    }
    return c.json(response, 400)
  }
  const { name }: CreateGuildRequest = request.data

  const guild: Guild = {
    name,
    id: randomUUID(),
    owner: user,
    admins: [user],
    srPlus: [],
    members: [],
  }

  await sql`insert into guilds ${sql({ guild: guild } as never)}`

  const response: CreateGuildResponse = {
    user,
  }
  return c.json(response)
})

app.get("/api/guilds", async (c) => {
  const user = await getOrCreateUser(c)
  const result = await sql<{ guild: Guild }[]>`select guild
      from guilds
      where
        guild @> ${{
    admins: [{ userId: user.userId }],
  } as never};`
  const response: GetMyGuildsResponse = {
    data: result.map((r) => r.guild),
    user,
  }
  return c.json(response)
})

const toInfo = (guild: Guild, role: GuildRole): GuildInfo => ({
  id: guild.id,
  name: guild.name,
  role,
  owner: guild.owner,
  admins: guild.admins,
  members: guild.members || [],
  // only admins see (and can share) the invite code
  inviteCode: role == "member" ? undefined : guild.inviteCode,
})

type Tx = Parameters<Parameters<typeof beginWithTimeout>[0]>[0]

const saveGuild = async (tx: Tx, guild: Guild) => {
  await tx`insert into guilds ${
    sql({ guild } as never)
  } on conflict ((guild->>'id')) do update set guild = EXCLUDED.guild;`
}

const newInviteCode = () => randomUUID().replaceAll("-", "").slice(0, 20)

// every guild you own, admin or belong to
app.get("/api/guilds/all", async (c) => {
  const user = await getOrCreateUser(c)
  const result = await sql<{ guild: Guild }[]>`select guild
      from guilds
      where
        guild @> ${{ admins: [{ userId: user.userId }] } as never}
        or guild @> ${{ members: [{ userId: user.userId }] } as never};`
  const data: GuildInfo[] = []
  for (const { guild } of result) {
    const role = roleOf(guild, user)
    if (role) data.push(toInfo(guild, role))
  }
  data.sort((a, b) => a.name.localeCompare(b.name))
  const response: GetGuildsInResponse = { data, user }
  return c.json(response)
})

app.get("/api/guild/:guildId", async (c) => {
  const user = await getOrCreateUser(c)
  const request = uuidSchema.safeParse(c.req.param("guildId"))
  if (!request.data) {
    const response: GetGuildResponse = {
      error: { message: "Invalid guild id" },
      user,
    }
    return c.json(response, 400)
  }
  const [result] = await sql<{ guild: Guild }[]>`select guild
      from guilds where guild @> ${{ id: request.data } as never};`
  const role = result?.guild && roleOf(result.guild, user)
  if (!result?.guild || !role) {
    const response: GetGuildResponse = {
      error: { message: "You are not in this guild" },
      user,
    }
    return c.json(response, 404)
  }
  const response: GetGuildResponse = { data: toInfo(result.guild, role), user }
  return c.json(response)
})

// every raid of a guild you belong to (the guild tab of My Raids)
app.get("/api/guild/:guildId/raids", async (c) => {
  const user = await getOrCreateUser(c)
  const request = uuidSchema.safeParse(c.req.param("guildId"))
  if (!request.data) {
    const response: GetGuildRaidsResponse = {
      error: { message: "Invalid guild id" },
      user,
    }
    return c.json(response, 400)
  }
  const guildId = request.data
  const [result] = await sql<{ guild: Guild }[]>`select guild
      from guilds where guild @> ${{ id: guildId } as never};`
  if (!result?.guild || !roleOf(result.guild, user)) {
    const response: GetGuildRaidsResponse = {
      error: { message: "You are not in this guild" },
      user,
    }
    return c.json(response, 404)
  }
  const raids = await sql<{ raid: Raid }[]>`select raid
      from raids
      where raid @> ${{ guildId, deleted: false } as never}
      order by raid->'time' desc
      limit 200;`
  const response: GetGuildRaidsResponse = {
    data: raids.map((r) => r.raid),
    user,
  }
  return c.json(response)
})

// guild admins get the invite code (made on first use); the owner can reset it
app.post("/api/guild/invite", async (c) => {
  const user = await getOrCreateUser(c)
  const request = z
    .object({ guildId: uuidSchema, reset: z.boolean().optional() })
    .safeParse(await c.req.json())
  if (!request.data) {
    const response: GuildInviteResponse = {
      error: { message: "Invalid request", issues: request.error.issues },
      user,
    }
    return c.json(response, 400)
  }
  const { guildId, reset }: GuildInviteRequest = request.data
  const response: [GuildInviteResponse, ContentfulStatusCode] =
    await beginWithTimeout(async (tx) => {
      const [result] = await tx<{ guild: Guild }[]>`select guild
          from guilds where guild @> ${{ id: guildId } as never} for update;`
      const guild = result?.guild
      const role = guild && roleOf(guild, user)
      if (!guild || (role != "owner" && role != "admin")) {
        return [{
          error: { message: "You are not an admin of that guild" },
          user,
        }, 400]
      }
      if (reset && role != "owner") {
        return [{
          error: { message: "Only the guild owner can reset the invite link" },
          user,
        }, 400]
      }
      if (!guild.inviteCode || reset) {
        guild.inviteCode = newInviteCode()
        await saveGuild(tx, guild)
      }
      return [{ user, data: toInfo(guild, role) }, 200]
    })
  return c.json(...response)
})

app.post("/api/guild/join", async (c) => {
  const user = await getOrCreateUser(c)
  const request = z
    .object({ code: z.string().min(8).max(64) })
    .safeParse(await c.req.json())
  if (!request.data) {
    const response: JoinGuildResponse = {
      error: { message: "Invalid invite link", issues: request.error.issues },
      user,
    }
    return c.json(response, 400)
  }
  const { code }: JoinGuildRequest = request.data
  const response: [JoinGuildResponse, ContentfulStatusCode] =
    await beginWithTimeout(async (tx) => {
      const [result] = await tx<{ guild: Guild }[]>`select guild
          from guilds where guild @> ${{
        inviteCode: code,
      } as never} for update;`
      const guild = result?.guild
      if (!guild) {
        return [{
          error: { message: "This invite link is not valid any more" },
          user,
        }, 404]
      }
      if (!roleOf(guild, user)) {
        guild.members = [...(guild.members || []), user]
        await saveGuild(tx, guild)
      }
      return [{ user, data: { guildId: guild.id, name: guild.name } }, 200]
    })
  return c.json(...response)
})

// the owner promotes and demotes; admins can remove regular members; anyone can leave
app.post("/api/guild/member", async (c) => {
  const user = await getOrCreateUser(c)
  const request = z
    .object({
      guildId: uuidSchema,
      userId: z.string().min(1).max(36),
      action: z.enum(["promote", "demote", "remove"]),
    })
    .safeParse(await c.req.json())
  if (!request.data) {
    const response: GuildMemberResponse = {
      error: { message: "Invalid request", issues: request.error.issues },
      user,
    }
    return c.json(response, 400)
  }
  const { guildId, userId, action }: GuildMemberRequest = request.data
  const fail = (
    message: string,
  ): [GuildMemberResponse, ContentfulStatusCode] => [
    { error: { message }, user },
    400,
  ]
  const response: [GuildMemberResponse, ContentfulStatusCode] =
    await beginWithTimeout(async (tx) => {
      const [result] = await tx<{ guild: Guild }[]>`select guild
          from guilds where guild @> ${{ id: guildId } as never} for update;`
      const guild = result?.guild
      const myRole = guild && roleOf(guild, user)
      if (!guild || !myRole) return fail("You are not in this guild")
      const changed = applyMemberChange(guild, user, userId, action)
      if (changed.error) return fail(changed.error)
      await saveGuild(tx, guild)
      const newRole = roleOf(guild, user)
      if (!newRole) {
        // you removed yourself: nothing left to show
        return [{ user, data: undefined }, 200]
      }
      return [{ user, data: toInfo(guild, newRole) }, 200]
    })
  return c.json(...response)
})

export default app
