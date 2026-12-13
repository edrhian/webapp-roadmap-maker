# Create a roadmap with an LLM

Roadmap Maker can import a roadmap written by an AI assistant. Paste the prompt below into the assistant (ChatGPT,
Claude, Gemini, a local model…), replace the last line with what you want, save the answer as a `.json` file (if the assistant wrapped it in a code block, save only what is inside) and use
**Import JSON** on the home page. Nothing in the file is run: the app checks it against its own rules and shows an
error if something is wrong (paste the error back to the assistant and ask it to fix the file).

Imported roadmaps get new ids, so the ids the assistant invents don't matter. Progress always starts as `unstarted`
unless you ask for something else.

## The prompt

````text
Create a learning/project roadmap as ONE JSON file for the app "Roadmap Maker". Answer with only the raw JSON
(no Markdown code fence, no other text).

Format:
{
  "format": "local-roadmaps",
  "roadmaps": [
    {
      "schemaVersion": 4,
      "id": "r1",
      "title": "Roadmap title",
      "description": "One or two sentences.",
      "tags": ["tag one", "tag two"],
      "createdAt": "2026-01-01T00:00:00.000Z",
      "updatedAt": "2026-01-01T00:00:00.000Z",
      "nodes": [
        { "id": "h1", "kind": "header", "title": "Phase 1: Name" },
        {
          "id": "n1",
          "title": "Node title",
          "description": "Markdown text: what to do and why.",
          "status": "unstarted",
          "note": "Short text shown next to the node (optional).",
          "cols": 2,
          "resources": [
            { "id": "n1-r1", "label": "Link title", "url": "https://example.com", "note": "Optional." }
          ],
          "children": [
            { "id": "n1-s1", "title": "Sub-node title", "description": "Markdown.", "status": "unstarted", "resources": [] }
          ]
        }
      ]
    }
  ]
}

Rules:
- "nodes" is the path from top to bottom, in order. Use "kind": "header" for phase/section titles: a header has
  ONLY id, kind and title (no description, status, note, cols, resources or children).
- A normal node has id, title, description, status, resources and children. "note" and "cols" are optional.
- Sub-nodes ("children") have id, title, description, status and resources only. They cannot have children,
  a note or cols. "cols" (1-4) on the parent is how many columns its sub-nodes are shown in.
- "status" is "unstarted", "done" or "skipped". Use "unstarted" for everything unless I say otherwise.
- Every "id" is a short unique text (for example n1, n1-s1, n1-r1). Resource ids must be unique within their item.
- Descriptions are Markdown. No HTML and no images.
- A resource has "label" and optionally "url" (full http:// or https:// link, no username or password) and "note".
  Only use links you are sure exist; otherwise leave "url" out.
- Limits: at most 200 nodes (headers count), 50 sub-nodes per node, 50 resources per item, 10 tags (each up to
  30 characters, no commas, no duplicates), titles up to 200 characters, a note up to 500 characters,
  descriptions up to 20000 characters.
- Use the same value for createdAt and updatedAt, in the form shown above.

My request:
<describe the roadmap you want here, for example: "a roadmap for a 3-phase web-app project: design, build,
launch, with 3-5 tasks per phase and sub-tasks where useful">
````

## Notes

- To change an existing roadmap, export it (**Export** in the roadmap), give the assistant the file and ask for the
  changes with the same rules. The file holds your descriptions, notes, links and progress, and a hosted assistant
  receives all of it, so remove anything private first or use a model you run yourself. Import the answer and choose **Keep both** in the import dialog: the answer usually
  keeps the roadmap's id, so **Replace mine** would overwrite the original, including its progress.
- The rules above are the same ones the app applies on import (`src/domain/model.ts`). The example below is checked
  by the tests (`npm test`), so this page stays correct when the format changes.

## Example of a valid file

```json
{
  "format": "local-roadmaps",
  "roadmaps": [
    {
      "schemaVersion": 4,
      "id": "r1",
      "title": "Launch a web app",
      "description": "From idea to first release.",
      "tags": ["project", "web"],
      "createdAt": "2026-01-01T00:00:00.000Z",
      "updatedAt": "2026-01-01T00:00:00.000Z",
      "nodes": [
        { "id": "h1", "kind": "header", "title": "Phase 1: Design" },
        {
          "id": "n1",
          "title": "Define the scope",
          "description": "Write what the first release **must** do and what it won't.",
          "status": "unstarted",
          "note": "Two weeks",
          "cols": 2,
          "resources": [
            { "id": "n1-r1", "label": "Example guide", "url": "https://example.com", "note": "Optional." }
          ],
          "children": [
            { "id": "n1-s1", "title": "List the users", "description": "", "status": "unstarted", "resources": [] },
            { "id": "n1-s2", "title": "List the features", "description": "", "status": "unstarted", "resources": [] }
          ]
        },
        { "id": "h2", "kind": "header", "title": "Phase 2: Build" },
        { "id": "n2", "title": "Set up the project", "description": "", "status": "unstarted", "resources": [], "children": [] }
      ]
    }
  ]
}
```
