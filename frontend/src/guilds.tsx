import { useEffect, useState } from "react"
import { NavLink, useNavigate } from "react-router"
import {
  Badge,
  Button,
  Group,
  Paper,
  Skeleton,
  Stack,
  Text,
  Title,
} from "@mantine/core"
import type {
  GetGuildsInResponse,
  GuildInfo,
  GuildRole,
} from "../shared/types.ts"

export const roleColor = (role: GuildRole) =>
  role == "owner" ? "orange" : role == "admin" ? "blue" : "gray"

export const GuildsPage = () => {
  const [guilds, setGuilds] = useState<GuildInfo[]>()
  const navigate = useNavigate()

  useEffect(() => {
    fetch("/api/guilds/all")
      .then((r) => r.json())
      .then((j: GetGuildsInResponse) => {
        if (j.error) alert(j.error.message)
        else if (j.data) setGuilds(j.data)
      })
  }, [])

  if (!guilds) return <Skeleton h={48} />

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={4}>Guilds</Title>
        <Button onClick={() => navigate("/guild/create")}>Create Guild</Button>
      </Group>
      {guilds.length == 0
        ? (
          <Text c="dimmed">
            You are not in a guild yet. Create one, or open an invite link from
            a guild admin.
          </Text>
        )
        : null}
      {guilds.map((guild) => (
        <NavLink to={`/guild/${guild.id}`} key={guild.id}>
          <Paper shadow="sm" p="sm" className="list-element">
            <Group justify="space-between">
              <Title order={5} c="var(--mantine-color-text)">
                {guild.name}
              </Title>
              <Badge color={roleColor(guild.role)}>{guild.role}</Badge>
            </Group>
          </Paper>
        </NavLink>
      ))}
    </Stack>
  )
}
