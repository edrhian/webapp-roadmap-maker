# Roadmap Maker

Requires Node.js `^22.12.0 || ^24.0.0 || >=26.0.0`.

    npm ci
    npm start        # builds, then serves http://127.0.0.1:47821
    npm test

## Everyday use (no `npm start` each time)

`npm start` builds and serves in one go and is meant for development. For daily use, build once and run the small
server in `scripts/serve.mjs` (no extra packages, listens on 127.0.0.1 only, same security headers as `vite preview`):

    npm run build    # after each update of the code
    npm run serve    # http://127.0.0.1:47821

The server reads the files from `dist` on every request and a build replaces them while it runs, so to update:
stop the server, `npm run build`, then start it again (a failed build then never gets served). The address
matters: saved roadmaps belong to `http://127.0.0.1:47821`, so don't change the host or the port (a different
address opens an empty library).

**Windows, start it by itself when you sign in** (no scripts to run):

1. `npm run build` (once; for later updates see above).
2. Press Win+R, type `shell:startup`, press Enter: your Startup folder opens.
3. Right-click `scripts\windows\start-roadmaps.vbs` and drag it into that folder with "Create shortcuts here"
   (or create a shortcut to it there).

From the next sign-in the app is at http://127.0.0.1:47821 with no window. Double-click the shortcut to start it now.
To undo it, delete the shortcut (that only prevents future starts). To stop the running server, run this in the
project folder:

    npm run stop

It stops the server only if the program on port 47821 really is `scripts/serve.mjs`, and tells you if something
else is using the port. Signing out also stops the server. By hand, in PowerShell, check first what is listening:

    $p = (Get-NetTCPConnection -LocalPort 47821 -State Listen).OwningProcess
    (Get-CimInstance Win32_Process -Filter "ProcessId = $p").CommandLine

If the command line contains `scripts\serve.mjs` (or `scripts/serve.mjs`), stop it with:

    Stop-Process -Id $p

If it shows anything else, don't stop it: another program is using the port.

Starting it twice is harmless: the second copy sees that the port is taken and exits. If you move the project
folder, make the shortcut again. If nothing starts, run `npm run serve` to see why (usually no build yet, or
Node.js is not on the PATH). Your roadmaps live in the browser, so none of this touches them.

## Share a roadmap as a web page

On a roadmap's page, "Export…" then "Web page to share" saves one `.roadmap.html` file: a read-only copy that needs neither this app
nor an install. Put it on any web site (for example GitHub Pages) or open it from disk. It shows the roadmap with its
tags, notes, headers, sub-nodes, descriptions and resources. Visitors can open every node and mark nodes Done or
Skipped for themselves: that progress is kept only in their own browser (per roadmap), starts empty whatever your own
progress is, and can be reset. They can also "Download JSON" (with their progress) and "Download HTML" (the same
page). "Import JSON" in the app accepts such a page too; the roadmap arrives as a normal copy. The page makes no
network requests, has no editing and stores nothing else. It is locked down by its own Content-Security-Policy, and
the roadmap text is shown as text only.

**Progress page.** "Export…" then "Progress page" saves a second kind of page, `.progress.html`, for showing how a project is going
(for example, a roadmap of your own project that others can follow). It shows your progress as it is at the moment of
the export, with the export date, and nothing in it can be changed: visitors can open nodes and read them, but they
cannot mark anything and the page stores nothing in their browser (its theme button lasts for the visit only). It does not update by itself: export it again
when the progress changes and replace the file on your site. Download JSON/HTML and importing the page back into the
app work as for the other page (the imported copy keeps the progress it was exported with).

## Create a roadmap with an LLM

`docs/llm-roadmap-prompt.md` has a prompt you can paste into an AI assistant (it describes the file format and its
limits). Replace its last line with what you want, save the answer as a `.json` file and use **Import JSON**. The
app validates the file on import, so a wrong answer is rejected with a message instead of stored.

## Data format

Roadmaps are saved as schema version 4. Files and browser data from builds before the vertical layout (schema versions
1 to 3) are not supported: importing such a file fails, and a roadmap of that kind already stored in the browser is
listed as damaged (the app asks before deleting anything; decline if you want to keep it). Files exported by this
version cannot be imported by an older build of the app. Replace has a catch in any build: replacing a stored roadmap
with an older backup of the same roadmap overwrites whatever the backup lacks, such as notes and headers (the dialog
only warns about replacement in general). Choose "Keep both (import as copy)" to preserve that content. Use the same
build for all tabs.
