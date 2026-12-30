import type { Instance, Raid, SrPlus } from "../shared/types.ts"
import { sumSrPlus } from "../shared/utils.ts"
import { raidIdToUrl } from "./copy-clipboard-button.tsx"
import { Base64 } from "js-base64"

// Gargul (https://github.com/papa-smurf/Gargul) imports soft-reserves as
// base64(zlib(json)), see SoftRes:decodeGargulData / readGargulData in
// Classes/SoftRes.lua. SR+ is exported as per-item bonus rolls, which Gargul
// turns into Boosted Roll points (see BoostedRolls:importFromSoftres).

const zlib = async (text: string): Promise<Uint8Array> => {
  // The "deflate" format of CompressionStream is zlib (RFC 1950)
  const stream = new Blob([text]).stream().pipeThrough(
    new CompressionStream("deflate"),
  )
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

const toUnixSeconds = (time: string) =>
  Math.floor(new Date(time).getTime() / 1000)

export const gargulExport = async (
  raid: Raid,
  instance: Instance,
  srPluses?: SrPlus[],
): Promise<string> => {
  const srPlusFor = (characterName: string, itemId: number) =>
    sumSrPlus(
      srPluses?.filter((srPlus) =>
        srPlus.characterName == characterName && srPlus.itemId == itemId
      ) ?? [],
    )

  const data = {
    metadata: {
      id: raid.id,
      url: raidIdToUrl(raid.id),
      raidStartsAt: toUnixSeconds(raid.time),
      note: raid.description,
      instances: [instance.name],
    },
    softreserves: raid.attendees.map((attendee) => ({
      name: attendee.character.name,
      // Gargul matches lowercase class names, e.g. "warrior"
      class: attendee.character.class.toLowerCase(),
      items: attendee.softReserves.map((sr, order) => ({
        id: sr.itemId,
        order,
        ...(sr.comment ? { note: sr.comment } : {}),
      })),
    })),
    hardreserves: raid.hardReserves.map((id) => ({ id })),
    ...(srPluses
      ? {
        bonusrolls: raid.attendees.map((attendee) => ({
          name: attendee.character.name,
          bonus: 0,
          perItemBonus: Object.fromEntries(
            attendee.softReserves
              .map((
                sr,
              ) => [sr.itemId, srPlusFor(attendee.character.name, sr.itemId)])
              .filter(([, bonus]) => bonus > 0),
          ),
        })).filter((entry) => Object.keys(entry.perItemBonus).length > 0),
      }
      : {}),
  }

  return Base64.fromUint8Array(await zlib(JSON.stringify(data)))
}
