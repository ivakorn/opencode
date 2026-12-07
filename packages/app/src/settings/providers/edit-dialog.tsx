import { Button } from "@opencode/ui/button"
import { useDialog } from "@opencode/ui/context/dialog"
import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitleGroup } from "@opencode/ui/dialog"
import { Field } from "@opencode/ui/field"
import { Icon } from "@opencode/ui/icon"
import { IconButton } from "@opencode/ui/icon-button"
import { Loader } from "@opencode/ui/loader"
import { TextInput } from "@opencode/ui/text-input"
import { createSignal, For, onMount, Show, type Component } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { formatServerError } from "@/runtime/server/errors"
import { showToast } from "@/shell/notifications/toast"
import { providerSlug, splitModelIDs, useProviderConfigActions, validEndpoint, type ProviderKey } from "./provider-config"

/** Changes the endpoint and API keys of an existing provider. */
export const DialogEditProvider: Component<{
  providerID: string
  providerName: string
  integrationID: string
  baseURL: string
  directory: string | undefined
}> = (props) => {
  const dialog = useDialog()
  const language = useLanguage()
  const actions = useProviderConfigActions(() => props.directory)

  const [baseURL, setBaseURL] = createSignal(props.baseURL)
  const [keys, setKeys] = createSignal<readonly ProviderKey[]>([])
  const [loading, setLoading] = createSignal(true)
  const [removed, setRemoved] = createSignal<readonly string[]>([])
  const [newKey, setNewKey] = createSignal("")
  const [saving, setSaving] = createSignal(false)
  const [error, setError] = createSignal<string>()

  const visibleKeys = () => keys().filter((item) => !removed().includes(item.id))

  const keyLabel = (item: ProviderKey) =>
    item.label === "default" ? language.t("settings.providers.edit.key.unnamed") : item.label

  onMount(() => {
    void actions.keys(props.integrationID).then(
      (items) => setKeys(items),
      (cause) =>
        showToast({
          title: language.t("common.requestFailed"),
          description: formatServerError(cause, language.t),
        }),
    ).finally(() => setLoading(false))
  })

  const remove = (item: ProviderKey) => {
    setRemoved((current) => [...current, item.id])
  }

  const save = async () => {
    if (saving()) return
    const endpoint = baseURL().trim()

    if (endpoint && !validEndpoint(endpoint)) {
      setError(language.t("settings.providers.edit.endpoint.invalid"))

      return
    }

    setError(undefined)
    setSaving(true)
    const key = newKey().trim()
    const changed = endpoint === props.baseURL ? undefined : endpoint || null

    try {
      if (changed !== undefined) {
        await actions.update({ providerID: props.providerID, baseURL: changed })
      }

      await Promise.all(removed().map((id) => actions.removeKey(id)))
      if (key) await actions.addKey({ integrationID: props.integrationID, key })
      if (changed === undefined && (removed().length > 0 || key)) await actions.refresh()
      dialog.close()
      showToast({
        variant: "success",
        icon: "circle-check",
        title: language.t("settings.providers.edit.saved.title", { provider: props.providerName }),
      })
    } catch (cause) {
      setSaving(false)
      showToast({ title: language.t("common.requestFailed"), description: formatServerError(cause, language.t) })
    }
  }

  return (
    <Dialog fit>
      <DialogHeader closeLabel={language.t("common.close")}>
        <DialogTitleGroup
          title={language.t("settings.providers.edit.title", { provider: props.providerName })}
          description={language.t("settings.providers.edit.description")}
        />
      </DialogHeader>
      <DialogBody class="gap-5 px-4 pb-2 pt-1">
        <Field invalid={error() !== undefined}>
          <Field.Label>{language.t("settings.providers.edit.endpoint")}</Field.Label>
          <TextInput
            class="!w-full"
            appearance="large"
            type="url"
            inputMode="url"
            autocomplete="off"
            spellcheck={false}
            placeholder={language.t("settings.providers.edit.endpoint.placeholder")}
            value={baseURL()}
            invalid={error() !== undefined}
            disabled={saving()}
            onInput={(event) => {
              setBaseURL(event.currentTarget.value)
              setError(undefined)
            }}
          />
          <Show when={error()}>{(message) => <span class="settings-provider-field-error">{message()}</span>}</Show>
        </Field>

        <div class="settings-provider-keys">
          <div class="settings-provider-keys-label">{language.t("settings.providers.edit.keys")}</div>
          <Show
            when={!loading()}
            fallback={
              <div class="settings-provider-keys-empty">
                <Loader />
              </div>
            }
          >
            <Show
              when={visibleKeys().length > 0}
              fallback={
                <div class="settings-provider-keys-empty">{language.t("settings.providers.edit.keys.empty")}</div>
              }
            >
              <ul class="settings-provider-key-list" data-scrollable>
                <For each={visibleKeys()}>
                  {(item) => (
                    <li class="settings-provider-key-row">
                      <Icon name="key" class="settings-provider-key-icon" />
                      <span class="settings-provider-key-label">{keyLabel(item)}</span>
                      <IconButton
                        variant="ghost-muted"
                        size="small"
                        icon={<Icon name="close" />}
                        disabled={saving()}
                        aria-label={language.t("settings.providers.edit.key.remove", { label: keyLabel(item) })}
                        onClick={() => remove(item)}
                      />
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          </Show>
        </div>

        <Field>
          <Field.Label>{language.t("settings.providers.edit.key")}</Field.Label>
          <TextInput
            class="!w-full"
            appearance="large"
            type="password"
            autocomplete="off"
            spellcheck={false}
            placeholder={language.t("settings.providers.edit.key.placeholder")}
            value={newKey()}
            disabled={saving()}
            onInput={(event) => setNewKey(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault()
                void save()
              }
            }}
          />
        </Field>
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" autofocus disabled={saving()} onClick={() => dialog.close()}>
          {language.t("common.cancel")}
        </Button>
        <Button variant="submit" disabled={saving()} aria-busy={saving() || undefined} onClick={() => void save()}>
          {saving() ? language.t("common.saving") : language.t("common.save")}
        </Button>
      </DialogFooter>
    </Dialog>
  )
}

/** Adds an OpenAI-compatible provider: its endpoint, model IDs and first API key. */
export const DialogCreateProvider: Component<{
  taken: ReadonlySet<string>
  directory: string | undefined
}> = (props) => {
  const dialog = useDialog()
  const language = useLanguage()
  const actions = useProviderConfigActions(() => props.directory)

  const [name, setName] = createSignal("")
  const [baseURL, setBaseURL] = createSignal("")
  const [models, setModels] = createSignal("")
  const [apiKey, setApiKey] = createSignal("")
  const [saving, setSaving] = createSignal(false)
  const [nameError, setNameError] = createSignal<string>()
  const [endpointError, setEndpointError] = createSignal<string>()
  const [modelsError, setModelsError] = createSignal<string>()

  const save = async () => {
    if (saving()) return
    const providerName = name().trim()
    const endpoint = baseURL().trim()
    const modelIDs = splitModelIDs(models())
    const nameProblem = providerName ? undefined : language.t("settings.providers.create.name.invalid")
    const endpointProblem = !endpoint
      ? language.t("settings.providers.create.endpoint.required")
      : validEndpoint(endpoint)
        ? undefined
        : language.t("settings.providers.create.endpoint.invalid")
    const modelsProblem = modelIDs.length > 0 ? undefined : language.t("settings.providers.create.models.invalid")

    setNameError(nameProblem)
    setEndpointError(endpointProblem)
    setModelsError(modelsProblem)

    if (nameProblem || endpointProblem || modelsProblem) return

    const providerID = providerSlug(providerName, props.taken)
    const key = apiKey().trim()
    setSaving(true)

    try {
      await actions.create({ providerID, name: providerName, baseURL: endpoint, models: modelIDs })
      if (key) {
        try {
          await actions.addKey({ integrationID: providerID, key })
        } catch (cause) {
          showToast({
            title: language.t("common.requestFailed"),
            description: formatServerError(cause, language.t),
          })
          dialog.close()

          return
        }
      }

      dialog.close()
      showToast({
        variant: "success",
        icon: "circle-check",
        title: language.t("settings.providers.create.saved.title", { provider: providerName }),
        description: language.t("settings.providers.create.saved.description"),
      })
    } catch (cause) {
      setSaving(false)
      showToast({ title: language.t("common.requestFailed"), description: formatServerError(cause, language.t) })
    }
  }

  return (
    <Dialog fit>
      <DialogHeader closeLabel={language.t("common.close")}>
        <DialogTitleGroup
          title={language.t("settings.providers.create.title")}
          description={language.t("settings.providers.create.description")}
        />
      </DialogHeader>
      <DialogBody class="gap-5 px-4 pb-2 pt-1">
        <Field invalid={nameError() !== undefined}>
          <Field.Label>{language.t("settings.providers.create.name")}</Field.Label>
          <TextInput
            class="!w-full"
            appearance="large"
            autocomplete="off"
            spellcheck={false}
            placeholder={language.t("settings.providers.create.name.placeholder")}
            value={name()}
            invalid={nameError() !== undefined}
            disabled={saving()}
            onInput={(event) => {
              setName(event.currentTarget.value)
              setNameError(undefined)
            }}
          />
          <Show when={nameError()}>{(message) => <span class="settings-provider-field-error">{message()}</span>}</Show>
        </Field>

        <Field invalid={endpointError() !== undefined}>
          <Field.Label>{language.t("settings.providers.edit.endpoint")}</Field.Label>
          <TextInput
            class="!w-full"
            appearance="large"
            type="url"
            inputMode="url"
            autocomplete="off"
            spellcheck={false}
            placeholder={language.t("settings.providers.edit.endpoint.placeholder")}
            value={baseURL()}
            invalid={endpointError() !== undefined}
            disabled={saving()}
            onInput={(event) => {
              setBaseURL(event.currentTarget.value)
              setEndpointError(undefined)
            }}
          />
          <Show when={endpointError()}>
            {(message) => <span class="settings-provider-field-error">{message()}</span>}
          </Show>
        </Field>

        <Field invalid={modelsError() !== undefined}>
          <Field.Label>{language.t("settings.providers.create.models")}</Field.Label>
          <TextInput
            class="!w-full"
            appearance="large"
            autocomplete="off"
            spellcheck={false}
            placeholder={language.t("settings.providers.create.models.placeholder")}
            value={models()}
            invalid={modelsError() !== undefined}
            disabled={saving()}
            onInput={(event) => {
              setModels(event.currentTarget.value)
              setModelsError(undefined)
            }}
          />
          <span class="settings-provider-field-hint">{language.t("settings.providers.create.models.description")}</span>
          <Show when={modelsError()}>
            {(message) => <span class="settings-provider-field-error">{message()}</span>}
          </Show>
        </Field>

        <Field>
          <Field.Label>{language.t("settings.providers.edit.key")}</Field.Label>
          <TextInput
            class="!w-full"
            appearance="large"
            type="password"
            autocomplete="off"
            spellcheck={false}
            placeholder={language.t("settings.providers.edit.key.placeholder")}
            value={apiKey()}
            disabled={saving()}
            onInput={(event) => setApiKey(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault()
                void save()
              }
            }}
          />
        </Field>
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" autofocus disabled={saving()} onClick={() => dialog.close()}>
          {language.t("common.cancel")}
        </Button>
        <Button variant="submit" disabled={saving()} aria-busy={saving() || undefined} onClick={() => void save()}>
          {saving() ? language.t("common.saving") : language.t("settings.providers.create.add")}
        </Button>
      </DialogFooter>
    </Dialog>
  )
}

/** Renames a provider by writing its display name to config. */
export const DialogRenameProvider: Component<{ providerID: string; providerName: string; directory?: string }> = (
  props,
) => {
  const dialog = useDialog()
  const language = useLanguage()
  const actions = useProviderConfigActions(() => props.directory)

  const [name, setName] = createSignal(props.providerName)
  const [saving, setSaving] = createSignal(false)
  const [error, setError] = createSignal<string>()

  const save = async () => {
    if (saving()) return
    const value = name().trim()

    if (!value) {
      setError(language.t("settings.providers.rename.name.invalid"))

      return
    }

    setError(undefined)
    setSaving(true)

    try {
      if (value !== props.providerName) await actions.update({ providerID: props.providerID, name: value })
      dialog.close()
      showToast({
        variant: "success",
        icon: "circle-check",
        title: language.t("settings.providers.edit.saved.title", { provider: value }),
      })
    } catch (cause) {
      setSaving(false)
      showToast({ title: language.t("common.requestFailed"), description: formatServerError(cause, language.t) })
    }
  }

  return (
    <Dialog fit>
      <DialogHeader closeLabel={language.t("common.close")}>
        <DialogTitleGroup title={language.t("settings.providers.rename.title")} />
      </DialogHeader>
      <DialogBody class="gap-5 px-4 pb-2 pt-1">
        <Field invalid={error() !== undefined}>
          <Field.Label>{language.t("settings.providers.rename.name")}</Field.Label>
          <TextInput
            class="!w-full"
            appearance="large"
            autocomplete="off"
            spellcheck={false}
            value={name()}
            invalid={error() !== undefined}
            disabled={saving()}
            onInput={(event) => {
              setName(event.currentTarget.value)
              setError(undefined)
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault()
                void save()
              }
            }}
          />
          <Show when={error()}>{(message) => <span class="settings-provider-field-error">{message()}</span>}</Show>
        </Field>
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" autofocus disabled={saving()} onClick={() => dialog.close()}>
          {language.t("common.cancel")}
        </Button>
        <Button variant="submit" disabled={saving()} aria-busy={saving() || undefined} onClick={() => void save()}>
          {saving() ? language.t("common.saving") : language.t("common.save")}
        </Button>
      </DialogFooter>
    </Dialog>
  )
}

/** Removes a config-defined provider together with the keys stored for it. */
export const DialogRemoveProvider: Component<{ providerID: string; providerName: string; directory?: string }> = (
  props,
) => {
  const dialog = useDialog()
  const language = useLanguage()
  const actions = useProviderConfigActions(() => props.directory)
  const [saving, setSaving] = createSignal(false)

  const remove = async () => {
    if (saving()) return
    setSaving(true)

    try {
      await actions.remove({ providerID: props.providerID })
      dialog.close()
      showToast({
        variant: "success",
        icon: "circle-check",
        title: language.t("settings.providers.remove.removed.title", { provider: props.providerName }),
        description: language.t("settings.providers.remove.removed.description"),
      })
    } catch (cause) {
      setSaving(false)
      showToast({ title: language.t("common.requestFailed"), description: formatServerError(cause, language.t) })
    }
  }

  return (
    <Dialog fit>
      <DialogHeader hideClose>
        <DialogTitleGroup
          title={language.t("settings.providers.remove.title", { provider: props.providerName })}
          description={language.t("settings.providers.remove.description")}
        />
      </DialogHeader>
      <DialogFooter>
        <Button variant="ghost" autofocus disabled={saving()} onClick={() => dialog.close()}>
          {language.t("common.cancel")}
        </Button>
        <Button variant="danger" disabled={saving()} aria-busy={saving() || undefined} onClick={() => void remove()}>
          {saving() ? language.t("common.saving") : language.t("settings.providers.remove.button")}
        </Button>
      </DialogFooter>
    </Dialog>
  )
}
