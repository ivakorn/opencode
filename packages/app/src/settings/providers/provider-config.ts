import type { CredentialEntry } from "@opencode/client/promise"
import { useServerSDK } from "@/runtime/server/client"
import { useData } from "@/runtime/server/current"

/** The package every provider added through Settings uses: a host that serves the OpenAI API at its base URL. */
export const OPENAI_COMPATIBLE_PACKAGE = "@opencode/ai/providers/openai-compatible"

export type ProviderKey = CredentialEntry & { value: Extract<CredentialEntry["value"], { type: "key" }> }

/** A stable provider ID from a display name, made unique against the providers that already exist. */
export function providerSlug(name: string, taken: ReadonlySet<string>) {
  const base =
    name
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "provider"
  const unique = (candidate: string, index: number) => (index === 1 ? candidate : `${candidate}-${index}`)
  let index = 1

  while (taken.has(unique(base, index))) index += 1

  return unique(base, index)
}

/** Model IDs from a comma or newline separated list, without blanks or duplicates. */
export function splitModelIDs(raw: string) {
  return Array.from(
    new Set(
      raw
        .split(/[\n,]/)
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  )
}

/** Whether a string is an http or https URL with a host. */
export function validEndpoint(value: string) {
  if (!URL.canParse(value)) return false
  const url = new URL(value)

  return (url.protocol === "http:" || url.protocol === "https:") && url.host !== ""
}

/** Reads, writes and removes configured providers and the keys that belong to them. */
export function useProviderConfigActions(directory: () => string | undefined) {
  const sdk = useServerSDK()
  const data = useData()

  const location = () => {
    const value = directory()

    return value ? { directory: value } : undefined
  }

  const refresh = async () => {
    const ref = location()
    data.location.provider.invalidate(ref)
    data.location.model.invalidate(ref)
    data.location.integration.invalidate(ref)
    await Promise.all([
      data.location.provider.sync(ref),
      data.location.model.sync(ref),
      data.location.integration.sync(ref),
    ])
  }

  const update = async (input: {
    providerID: string
    name?: string
    /** `null` removes the configured endpoint, falling back to the provider default. */
    baseURL?: string | null
    models?: readonly string[]
  }) => {
    const models = input.models?.length ? Object.fromEntries(input.models.map((id) => [id, {}])) : undefined

    await sdk.api.experimental.config.update({
      providers: {
        [input.providerID]: {
          name: input.name,
          settings: input.baseURL === undefined ? undefined : { baseURL: input.baseURL },
          models,
        },
      },
    })
    await refresh().catch(() => undefined)
  }

  const create = async (input: {
    providerID: string
    name: string
    baseURL: string
    models: readonly string[]
  }) => {
    await sdk.api.experimental.config.update({
      providers: {
        [input.providerID]: {
          name: input.name,
          package: OPENAI_COMPATIBLE_PACKAGE,
          settings: { baseURL: input.baseURL },
          models: Object.fromEntries(input.models.map((id) => [id, {}])),
        },
      },
    })
    await refresh().catch(() => undefined)
  }

  const remove = async (input: { providerID: string; integrationID?: string }) => {
    const credentials = await sdk.api.credential.list()
    const owned = credentials.filter((item) => item.integrationID === (input.integrationID ?? input.providerID))

    await Promise.all(owned.map((item) => sdk.api.credential.remove({ credentialID: item.id })))
    await sdk.api.experimental.config.update({ providers: { [input.providerID]: null } })
    await refresh().catch(() => undefined)
  }

  const keys = async (integrationID: string) => {
    const credentials = await sdk.api.credential.list()

    return credentials.filter(
      (item): item is ProviderKey => item.integrationID === integrationID && item.value.type === "key",
    )
  }

  const addKey = async (input: { integrationID: string; key: string }) =>
    sdk.api.credential.create({
      integrationID: input.integrationID,
      value: { type: "key", key: input.key },
    })

  const removeKey = (credentialID: string) => sdk.api.credential.remove({ credentialID })

  return { refresh, update, create, remove, keys, addKey, removeKey }
}
