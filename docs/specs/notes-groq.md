# Reading the notes with Groq

Status: **proposed**, to agree before building.

Part of the [wing-alert spec](wing-alert.md): slice 20. Requirement IDs (`FR-20.x`) are unique across all spec files. It changes how slice 15 ([session-log.md](session-log.md)) reads the notes: which model, which key, and the cost. Everything else in slice 15 stays: the fields, the prompt file, `prompt_version`, and the tags on the day page.

Slice 15 was going to use Claude Haiku, which needs a paid Anthropic API key. [Groq](https://console.groq.com/) has a free tier with open models that can answer in a fixed JSON format, which is all this needs. The job runs once a day and only calls the model when there's a new note, which won't happen every day, so it's nowhere near the free limits.

Built after slice 15, or as part of it: branch `feat/notes-groq`.

```mermaid
flowchart LR
    sessions[(data/sessions/<br/>notes without fields)]
    daily[Daily job]:::hot
    groq([Groq API<br/>free tier]):::ext
    fields[(extracted fields<br/>next to each note)]

    sessions --> daily
    daily -- "note + spot + day<br/>(no name)" --> groq
    groq -- "fields as JSON" --> daily
    daily --> fields

    classDef hot fill:#EB1F1F,stroke:#9E0F14,stroke-width:3px,color:#fff,font-weight:bold
    classDef ext fill:#5B3FD9,stroke:#3A2899,stroke-width:3px,color:#fff,font-weight:bold
```

- **FR-20.1** **The model:** the notes are read by a model on Groq's API instead of Claude Haiku. Its id is `notes_model` in `config/settings.yaml`, picked from Groq's models that support structured outputs (`json_schema`), so it can be swapped when Groq's free list changes without touching code. The fields are the ones in FR-15.1. *Changes FR-15.1.*
- **FR-20.2** **The call:** a plain `httpx` POST to Groq's chat completions endpoint (`https://api.groq.com/openai/v1/chat/completions`), one request per note, with `response_format` set to the FR-15.1 schema as `json_schema` and `strict: true`. No SDK. A reply that doesn't match the schema is dropped and the note tried again next run. Only the note, the spot and the day are sent, never the name; the notes are public on the site anyway.
- **FR-20.3** **When it calls:** only for notes with no fields, or fields from an older `prompt_version` (FR-15.3). Most days there are none, so there's no call at all. A day with more than 20 such notes (after a `prompt_version` bump) does 20 and leaves the rest for the next runs.
- **FR-20.4** **The key** lives in the GitHub secret `GROQ_API_KEY`. Without it, or if Groq fails or answers 429 (over its limits), the run skips reading the notes and tries again next time; the reports still show, just without the tags. *Changes FR-15.4.*
- **FR-20.5** **Cost:** none, on Groq's free tier. *Changes FR-15.6.*
- **FR-20.6** The `model` stored with the fields (FR-15.2) is the Groq model id, e.g. `groq:<model id>`, so it's clear later which notes were read by which model.
