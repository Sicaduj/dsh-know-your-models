# Security Policy

## Supported versions

| Version | Supported |
|---|---|
| 1.0.x | Yes |
| < 1.0 | No |

Security fixes are released against the latest supported 1.0.x line and run on DeepSeek Harness `^0.4.1-alpha.1`.

## Reporting a vulnerability

Please report suspected vulnerabilities privately through GitHub's **Security → Report a vulnerability** (private vulnerability reporting) on `https://github.com/Sicaduj/dsh-model-discovery-metadata` rather than opening a public issue with exploit details or secrets.

Never include real API keys, session cookies, or credential files in a report. Include the DSH version, plugin version, reproduction steps using a local mock endpoint, and sanitized logs.

## Credential handling and security model

- **Authentication:** the Host route `/dsh-model-discovery` is registered with `auth: 'required'`, so DSH enforces browser session authentication before invoking the plugin handler. The plugin does not restrict callers to loopback IPs, so authenticated LAN users can use discovery; anyone who holds a valid DSH browser session for the deployment can call the endpoint.
- **Host-side credential resolution:** stored `apiKeyEnv` references are resolved on the Host via `credentials.resolve(ref)`; stored credentials are never sent to the browser by this plugin. `nativeAuth.env` environment variables are consulted only when the profile has no `apiKeyEnv` and no draft `apiKey`. When a named `apiKeyEnv` credential is missing, the plugin does not fall back to unrelated environment variables.
- **Draft keys:** an `apiKey` typed into an unsaved provider form is sent by the browser to the same-origin Host route (`credentials: 'same-origin'`) for that interrogation only. The plugin never writes draft keys to settings or files, and never stores them in client discovery snapshots.
- **No secret logging:** the plugin never logs API keys, `Authorization` headers, or request bodies.
- **Header validation:** API keys are trimmed and validated against printable non-space ASCII (`0x21`–`0x7E`) before being placed in upstream headers. Errors report a generic message (or only the credential reference name `ref` for stored credentials), never the key value.
- **Error redaction and URL hygiene:** error strings returned by the endpoint strip URL `username`/`password` userinfo, replace every known key occurrence of length `>= 4` characters with `***`, collapse control characters, and are capped at 2000 characters. Every handler response includes `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`.
- **Egress limits:** live listing requests only target `http:` or `https:` URLs with a valid hostname; `file:`, `data:`, `javascript:`, `ftp:`, and other schemes are refused before fetching. Upstream listing responses are capped at 4 MiB (configurable positive integer `maxResponseBytes`) using both `Content-Length` and actual streamed byte counting, and requests use `AbortSignal.timeout` (`timeoutMs`, clamped 1000–120000 ms). Inbound POST bodies are capped at 64 KiB (HTTP 413 on overflow).
- **Client model-row safety:** model rows are enriched only on explicit model-list fetch + adoption flows; manual row edits after adoption, existing row display names, non-matching snapshots, and DeepSeek adapter model rows/profiles (`llm-deepseek`, `inputModalities`/`systemPromptUpdate`/`toolUpdate` row keys) are never modified by the plugin.
