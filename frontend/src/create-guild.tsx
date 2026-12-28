import { useState } from "react"
import { useNavigate } from "react-router"
import { Button, Paper, Stack, TextInput } from "@mantine/core"
import type {
  CreateGuildRequest,
  CreateGuildResponse,
} from "../shared/types.ts"

export const CreateGuild = () => {
  const [name, setName] = useState("")
  const navigate = useNavigate()

  const createGuild = () => {
    const request: CreateGuildRequest = {
      name,
    }
    fetch("/api/guild/create", {
      method: "POST",
      body: JSON.stringify(request),
    })
      .then((r) => r.json())
      .then((j: CreateGuildResponse) => {
        if (j.error) {
          alert(j.error.message)
        } else {
          navigate("/guilds")
        }
      })
  }

  return (
    <Paper shadow="sm" p="sm">
      <Stack>
        <TextInput
          label="Guild name"
          maxLength={40}
          placeholder="Guild name"
          value={name}
          onChange={(e) => setName(e.currentTarget.value)}
        />
        <Button mt="sm" disabled={!name} onClick={createGuild}>
          Create Guild
        </Button>
      </Stack>
    </Paper>
  )
}
