import type { SrPlus } from "../shared/types.ts"

type RemoveOneType = <T>(filter: (e: T) => boolean, list: T[]) => T[]

export const removeOne: RemoveOneType = (filter, list) => {
  const match = list.find((e) => filter(e))
  if (!match) return list
  const idx = list.indexOf(match)
  return [...list.slice(0, idx), ...list.slice(idx + 1)]
}

export const formatTime = (time: string) =>
  Intl.DateTimeFormat(navigator.language, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(time))

export const diff = (before: number[], after: number[]) => {
  const added = before.reduce((acc, cur) => removeOne((e) => e == cur, acc), [
    ...after,
  ])
  const removed = after.reduce((acc, cur) => removeOne((e) => e == cur, acc), [
    ...before,
  ])
  return { added, removed }
}

export const raidIdToUrl = (raidId: string): string => {
  const { protocol, hostname, port } = globalThis.location
  return `${protocol}//${hostname}${
    hostname == "localhost" ? `:${port}` : ""
  }/${raidId}`
}

export const choice = <T>(array: readonly T[]): T => {
  // Return a random element
  return array[Math.floor(Math.random() * array.length)]
}

export const sample = <T>(array: readonly T[], k: number): T[] => {
  // Return a k length array of unique elements
  // Partial Fisher-Yates shuffle (which I implemented myself)
  const result = [...array]
  const n = result.length
  for (let i = 0; i < k; i++) {
    const j = i + Math.floor(Math.random() * (n - i))
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result.slice(0, k)
}

const sum = (array: number[]) =>
  array.reduce((accumulator, currentValue) => (accumulator + currentValue), 0)

export const randint = (min: number, max: number): number => {
  // Return a random integer between two values, inclusive
  // https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Math/random#getting_a_random_integer_between_two_values_inclusive
  min = Math.ceil(min)
  max = Math.floor(max)
  return Math.floor(Math.random() * (max - min + 1) + min)
}

export const sumSrPlus = (srPluses: SrPlus[]) => {
  return sum(
    srPluses.map((srPlus) => srPlus.type == "manual" ? srPlus.value : 10),
  )
}

// WoW Forever names are a first and a last name, each 2-12 letters
// (accented letters allowed), e.g. "Jaina Proudmoore".
export const CHARACTER_NAME_WORD_MAX = 12
export const CHARACTER_NAME_MAX = CHARACTER_NAME_WORD_MAX * 2 + 1

const capitalize = (word: string) =>
  word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()

// Clean up a name while it's being typed: letters only, at most two words
// separated by a single space, each word capitalized. A trailing space is
// kept so the user can go on to type the last name.
export const formatCharacterName = (characterName: string) => {
  const cleaned = characterName
    .replace(/[^\p{L} ]/gu, "")
    .replace(/ +/g, " ")
    .replace(/^ /, "")
  const [first = "", last] = cleaned.split(" ")
  return last === undefined
    ? capitalize(first.slice(0, CHARACTER_NAME_WORD_MAX))
    : `${capitalize(first.slice(0, CHARACTER_NAME_WORD_MAX))} ${
      capitalize(last.slice(0, CHARACTER_NAME_WORD_MAX))
    }`
}

const characterNameRegex = new RegExp(
  `^\\p{Lu}\\p{Ll}{1,${CHARACTER_NAME_WORD_MAX - 1}} \\p{Lu}\\p{Ll}{1,${
    CHARACTER_NAME_WORD_MAX - 1
  }}$`,
  "u",
)

export const isValidCharacterName = (characterName: string) =>
  characterNameRegex.test(characterName)
