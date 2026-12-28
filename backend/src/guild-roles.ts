import type {
  Guild,
  GuildMemberRequest,
  GuildRole,
  User,
} from "../shared/types.ts"

export const roleOf = (guild: Guild, user: User): GuildRole | undefined => {
  if (guild.owner.userId == user.userId) return "owner"
  if (guild.admins.some((u) => u.userId == user.userId)) return "admin"
  if ((guild.members || []).some((u) => u.userId == user.userId)) {
    return "member"
  }
}

// The owner promotes and demotes. Admins can remove regular members. Anyone can leave
// (except the owner). Changes the guild in place; returns an error message if not allowed.
export const applyMemberChange = (
  guild: Guild,
  actor: User,
  targetId: string,
  action: GuildMemberRequest["action"],
): { error?: string } => {
  const myRole = roleOf(guild, actor)
  if (!myRole) return { error: "You are not in this guild" }
  const target = [...guild.admins, ...(guild.members || [])].find((u) =>
    u.userId == targetId
  )
  const targetRole = target && roleOf(guild, target)
  if (!target || !targetRole) {
    return { error: "That person is not in the guild" }
  }
  if (targetRole == "owner") return { error: "The owner can't be changed" }

  if (action == "promote" || action == "demote") {
    if (myRole != "owner") return { error: "Only the guild owner can do that" }
    if (action == "promote" && targetRole != "member") {
      return { error: "That person is already an admin" }
    }
    if (action == "demote" && targetRole != "admin") {
      return { error: "That person is not an admin" }
    }
    const members = (guild.members || []).filter((u) => u.userId != targetId)
    const admins = guild.admins.filter((u) => u.userId != targetId)
    if (action == "promote") admins.push(target)
    else members.push(target)
    guild.admins = admins
    guild.members = members
    return {}
  }

  const allowed = targetId == actor.userId || myRole == "owner" ||
    (myRole == "admin" && targetRole == "member")
  if (!allowed) return { error: "You can't remove that person" }
  guild.admins = guild.admins.filter((u) => u.userId != targetId)
  guild.members = (guild.members || []).filter((u) => u.userId != targetId)
  return {}
}
