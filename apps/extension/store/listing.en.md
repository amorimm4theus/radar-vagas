# Radar de Vagas: Chrome Web Store listing (en)

## Name

Radar de Vagas

## Short description (max 132 characters)

Local bridge between Radar de Vagas and your Chrome: the agent reads and fills job forms. It never submits applications.

## Detailed description

Radar de Vagas is a local portal that organizes the job openings you follow. This extension is the bridge between it and your Chrome: the Radar agent opens the jobs you picked, reads the page, fills in the form with data from your profile, and stops before submitting.

What it does

- Side panel with live agent tasks, questions when the agent needs you, and a Stop button.
- Reads the open job posting and builds a compact page summary for the agent.
- Fills fields and selects options, highlighting on the page what it is doing.
- Groups the tabs a task opened so you can find and close them.
- Four-step onboarding: local server, pairing, AI, and profile.
- Keyboard shortcut Alt+Shift+R to open the panel.

What it never does

- It never clicks submit, apply, or publish: when filling ends it only highlights the button and asks you to review and send.
- It does not solve CAPTCHAs and does not hide that it is automation.
- It sends no data to third parties. It only talks to the local Radar server (127.0.0.1) and only accepts a loopback server.

Real typing
The extension types and clicks like a real keyboard and mouse (the "debugger" permission), works on forms that ignore simulated text, and attaches your resume. Chrome shows its "started debugging this browser" bar during each action. An animated cursor shows what the agent is doing and can be turned off in settings.

Requires Radar de Vagas running on your machine.

## Single purpose

Connect the local Radar de Vagas to Chrome so its agent can read and fill job forms for postings the user chose, always leaving the final submission to the user.

## Permission justifications

- scripting: injects, on demand, the reader that builds the page summary and performs filling in the tab the task opened.
- storage: stores the pairing token and local server URL (local) and the connection state (session).
- alarms: periodically wakes the service worker to reconnect to the local server if the socket dropped.
- tabGroups: groups the tabs opened by a task so the user can find and close them. Optional: if it fails, the tab opens ungrouped.
- sidePanel: shows the panel with tasks, agent questions, Stop button, onboarding, and settings.
- Access to all sites (host permissions): the user chooses which jobs to open and the job sites' domains cannot be known in advance. The extension only acts on the tab of the running task.
- debugger (required: Chrome does not allow it to be optional): enables typing and clicking with real keyboard and mouse events, works on forms that ignore simulated text, and enables resume upload. It is attached only to the task's tab, only during each action, and detached right after. If attaching fails (another debugging tool, chrome:// pages), the content-script fallback is used, except for upload.

## Data usage

No data is collected, sold, or sent to third parties. All communication is with the local server at 127.0.0.1. See PRIVACY.md and the full policy (pt-BR) in docs/privacidade.html.
