import { useEffect, useState } from "react"
import { NavLink, useNavigate, useParams } from "react-router"
import {
  Badge,
  Button,
  CopyButton,
  Group,
  Paper,
  Skeleton,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core"
import { modals } from "@mantine/modals"
import type {
  GetGuildResponse,
  GuildInfo,
  GuildInviteRequest,
  GuildInviteResponse,
  GuildMemberRequest,
  GuildMemberResponse,
  User,
} from "../shared/types.ts"
import { roleColor } from "./guilds.tsx"

const displayName = (u: User) => u.username || `Guest ${u.userId.slice(0, 4)}`

export const GuildPage = ({ user }: { user: User }) => {
  const { guildId } = useParams()
  const navigate = useNavigate()
  const [guild, setGuild] = useState<GuildInfo>()
  const [error, setError] = useState<string>()

  useEffect(() => {
    fetch(`/api/guild/${guildId}`)
      .then((r) => r.json())
      .then((j: GetGuildResponse) => {
        if (j.error) setError(j.error.message)
        else if (j.data) setGuild(j.data)
      })
  }, [guildId, user])

  const isAdmin = guild?.role == "owner" || guild?.role == "admin"

  // admins get a code made the first time the guild page is opened
  useEffect(() => {
    if (!guild || !isAdmin || guild.inviteCode) return
    const request: GuildInviteRequest = { guildId: guild.id }
    fetch("/api/guild/invite", {
      method: "POST",
      body: JSON.stringify(request),
    })
      .then((r) => r.json())
      .then((j: GuildInviteResponse) => {
        if (j.data) setGuild(j.data)
      })
  }, [guild?.id, isAdmin])

  if (error) {
    return (
      <Stack>
        <Text c="red">{error}</Text>
        <Button onClick={() => navigate("/guilds")}>Back to guilds</Button>
      </Stack>
    )
  }
  if (!guild) return <Skeleton h={48} />

  const inviteLink = guild.inviteCode
    ? `${globalThis.location.origin}/guild/join/${guild.inviteCode}`
    : ""

  const resetInvite = () => {
    const request: GuildInviteRequest = { guildId: guild.id, reset: true }
    fetch("/api/guild/invite", {
      method: "POST",
      body: JSON.stringify(request),
    })
      .then((r) => r.json())
      .then((j: GuildInviteResponse) => {
        if (j.error) alert(j.error.message)
        else if (j.data) setGuild(j.data)
      })
  }

  const changeMember = (target: User, action: GuildMemberRequest["action"]) => {
    const request: GuildMemberRequest = {
      guildId: guild.id,
      userId: target.userId,
      action,
    }
    fetch("/api/guild/member", {
      method: "POST",
      body: JSON.stringify(request),
    })
      .then((r) => r.json())
      .then((j: GuildMemberResponse) => {
        if (j.error) alert(j.error.message)
        else if (j.data) setGuild(j.data)
        else navigate("/guilds") // you left the guild
      })
  }

  const confirm = (
    title: string,
    text: string,
    action: () => void,
  ) =>
    modals.openConfirmModal({
      title,
      children: <Text size="sm">{text}</Text>,
      labels: { confirm: "Yes", cancel: "Cancel" },
      onConfirm: action,
    })

  const MemberRow = (
    { member, role }: { member: User; role: "owner" | "admin" | "member" },
  ) => {
    const isMe = member.userId == user.userId
    const canPromote = guild.role == "owner" && role == "member"
    const canDemote = guild.role == "owner" && role == "admin"
    const canRemove = role != "owner" && (
      isMe || guild.role == "owner" ||
      (guild.role == "admin" && role == "member")
    )
    return (
      <Group justify="space-between" wrap="nowrap">
        <Group gap="xs">
          <Text>{displayName(member)}{isMe ? " (you)" : ""}</Text>
          <Badge color={roleColor(role)} size="sm">{role}</Badge>
        </Group>
        <Group gap="xs">
          {canPromote
            ? (
              <Button
                size="compact-xs"
                variant="light"
                onClick={() => changeMember(member, "promote")}
              >
                Make admin
              </Button>
            )
            : null}
          {canDemote
            ? (
              <Button
                size="compact-xs"
                variant="light"
                onClick={() => changeMember(member, "demote")}
              >
                Remove admin
              </Button>
            )
            : null}
          {canRemove
            ? (
              <Button
                size="compact-xs"
                variant="light"
                color="red"
                onClick={() =>
                  confirm(
                    isMe ? "Leave guild" : "Remove from guild",
                    isMe
                      ? `Leave ${guild.name}? You would need a new invite link to join again.`
                      : `Remove ${displayName(member)} from ${guild.name}?`,
                    () => changeMember(member, "remove"),
                  )}
              >
                {isMe ? "Leave" : "Remove"}
              </Button>
            )
            : null}
        </Group>
      </Group>
    )
  }

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={4}>{guild.name}</Title>
        <Badge color={roleColor(guild.role)}>{guild.role}</Badge>
      </Group>

      {isAdmin
        ? (
          <Paper shadow="sm" p="sm">
            <Stack gap="xs">
              <Text fw={500}>Invite link</Text>
              <Text size="xs" c="dimmed">
                Anyone who opens this link joins the guild and can see its
                raids. Only admins can see it.
              </Text>
              <Group wrap="nowrap">
                <TextInput flex={1} readOnly value={inviteLink} />
                <CopyButton value={inviteLink}>
                  {({ copied, copy }) => (
                    <Button onClick={copy} disabled={!inviteLink}>
                      {copied ? "Copied" : "Copy"}
                    </Button>
                  )}
                </CopyButton>
              </Group>
              {guild.role == "owner"
                ? (
                  <Button
                    size="compact-xs"
                    variant="subtle"
                    color="red"
                    w="fit-content"
                    onClick={() =>
                      confirm(
                        "Reset invite link",
                        "The current link will stop working. People already in the guild stay in it.",
                        resetInvite,
                      )}
                  >
                    Reset link
                  </Button>
                )
                : null}
            </Stack>
          </Paper>
        )
        : null}

      <Paper shadow="sm" p="sm">
        <Stack gap="xs">
          <Text fw={500}>
            Members ({1 +
              guild.admins.filter((a) => a.userId != guild.owner.userId)
                .length +
              guild.members.length})
          </Text>
          <MemberRow member={guild.owner} role="owner" />
          {guild.admins.filter((a) => a.userId != guild.owner.userId).map((
            a,
          ) => <MemberRow key={a.userId} member={a} role="admin" />)}
          {guild.members.map((m) => (
            <MemberRow key={m.userId} member={m} role="member" />
          ))}
        </Stack>
      </Paper>

      <NavLink to={`/?guild=${guild.id}`}>
        <Button fullWidth variant="default">See this guild's raids</Button>
      </NavLink>
    </Stack>
  )
}
