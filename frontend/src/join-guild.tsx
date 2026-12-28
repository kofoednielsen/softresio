import { useEffect, useState } from "react"
import { useNavigate, useParams } from "react-router"
import { Button, Paper, Skeleton, Stack, Text, Title } from "@mantine/core"
import type { JoinGuildRequest, JoinGuildResponse } from "../shared/types.ts"

export const JoinGuild = () => {
  const { code } = useParams()
  const navigate = useNavigate()
  const [result, setResult] = useState<JoinGuildResponse>()

  useEffect(() => {
    const request: JoinGuildRequest = { code: code || "" }
    fetch("/api/guild/join", { method: "POST", body: JSON.stringify(request) })
      .then((r) => r.json())
      .then((j: JoinGuildResponse) => setResult(j))
  }, [code])

  if (!result) return <Skeleton h={48} />

  return (
    <Paper shadow="sm" p="sm">
      <Stack>
        {result.data
          ? (
            <>
              <Title order={4}>You joined {result.data.name}</Title>
              <Text size="sm" c="dimmed">
                You can now see the guild's raids in My Raids. If you are not
                logged in with Discord, this only lasts on this browser.
              </Text>
              <Button
                onClick={() => navigate(`/?guild=${result.data!.guildId}`)}
              >
                See the guild's raids
              </Button>
            </>
          )
          : (
            <>
              <Title order={4}>Couldn't join the guild</Title>
              <Text c="red">{result.error?.message}</Text>
              <Button onClick={() => navigate("/")}>My Raids</Button>
            </>
          )}
      </Stack>
    </Paper>
  )
}
