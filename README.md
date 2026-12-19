# QRE Web Demo

[![AI Assisted](https://www.aihonestybadge.com/badges/ai-assisted-small.svg)](https://www.aihonestybadge.com)

This is a demo web page for [Quick Regular Expressions (QRE)](https://kildom.github.io/qre/). Try the playground at [QRE Web Demo](https://kildom.github.io/qre-web-demo/).

Use it to edit and run JavaScript examples using QRE syntax, with browser-based file storage and shareable links.

Developer and implementation details are in [AGENTS.md](./AGENTS.md).

## Development

Install dependencies and generate the QRE release data used by the app:

```sh
npm ci
npm run qre-update
```

Start the development server:

```sh
npm run dev
```

Build the production site:

```sh
npm run build
```
