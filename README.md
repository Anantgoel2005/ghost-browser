# Ghost Browser

<div align="center">
  <img src="./assets/banner.jpg" width="600" alt="Welcome to the World Wide Web - Ghost C2"/>
</div>
Ghost Browser is a privacy-focused desktop and mobile browser. The desktop application uses Electron,
React, and TypeScript. A new native Android application is under active development with Kotlin and
Jetpack Compose.

## Applications

- `src/` — current desktop browser
- `apps/android/` — new native Android browser
- `Android/` — legacy Capacitor Android prototype, retained temporarily for reference
- `darkroom-server/` — Dark Room messaging service

The current development roadmap is documented in [`docs/ROADMAP.md`](./docs/ROADMAP.md).

## Recommended IDE Setup

- [VSCode](https://code.visualstudio.com/) + [ESLint](https://marketplace.visualstudio.com/items?itemName=dbaeumer.vscode-eslint) + [Prettier](https://marketplace.visualstudio.com/items?itemName=esbenp.prettier-vscode)

## Project Setup

### Install

```bash
$ npm install
```

### Development

```bash
$ npm run dev
```

### Native Android

Open `apps/android` in Android Studio, or run:

```powershell
cd apps/android
./gradlew.bat testDebugUnitTest assembleDebug
```

### Build

```bash
# For windows
$ npm run build:win

# For macOS
$ npm run build:mac

# For Linux
$ npm run build:linux
```
