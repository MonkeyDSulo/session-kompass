/** One usage window: which one, how much is used (0 to 100), when it resets. */
export type Window = { kind: string; percentUsed: number; resetsAt?: string }

/** The limits, from the plugin settings (userConfig) or the defaults. */
export type Grenzen = {
  gelb_ab: number
  rot_ab: number
  cache_min: number
  korr_fenster_min: number
  korr_schwelle: number
  limit_knapp_prozent: number
  korrektur_muster: string
}

declare module 'claude-code' {
  interface PluginState {
    'session-kompass': {
      windows: Window[]
      /** Main-conversation compactions in this session. */
      kompr: number
      /** Clock ms of each prompt that matched the correction pattern. */
      korrekturen: number[]
      /** Clock ms of the last main-thread request. */
      letzteAnfrage: number
      grenzen: Grenzen | null
      /** True from a click on "Übergabe und neu" until that turn ends. */
      uebergabeOffen: boolean
    }
  }
}
