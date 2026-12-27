# Clanki for iPhone

A native app that talks to your own Clanki. [AGENTS.md](../../AGENTS.md) says how to run it in the
Simulator.

## Send a new version to TestFlight

```bash
pnpm --filter @clanki/mobile release:ios
```

This builds the app on your Mac and sends it to TestFlight, where it appears after about 15 minutes.
Every build gets the next build number by itself.

The version is in `package.json`, and nowhere else. Raise it before a release:

- **the patch**, `0.2.0` to `0.2.1`, when only JavaScript changed. Installed apps get it as an update, and
  iOS keeps showing the version of the build.
- **the minor**, `0.2.1` to `0.3.0`, when the native app changed. This needs a new build.
- **the major** for a milestone. This needs a new build too.

What leaves your Mac: your source code does not. EAS, a service of Expo, gets the finished app and
passes it on to Apple. It also keeps the certificate and the keys that sign and upload the app.

## Put the development app on your iPhone

```bash
pnpm --filter @clanki/mobile build:dev
```

This builds "Clanki dev" on your Mac, uploads it to expo.dev, and prints a link. Open the link on your
iPhone and tap Install. No cable and no TestFlight. The app has its own data, so it sits next to the
Clanki from TestFlight.

The app starts with a list of what it can load:

- the code on your Mac, over your own Wi-Fi, while this runs:
  `pnpm --filter @clanki/mobile exec expo start --dev-client`
- an update that you published to `development`. Sign in to Expo in the app to see them, or scan the
  QR code of the update on expo.dev.

It pairs with a Clanki at an `https` address.

## Send new JavaScript without a new build

```bash
pnpm --filter @clanki/mobile publish:update development
```

Every build listens to one channel on expo.dev. Clanki dev has `development`, and lists its updates when
it starts. The app from TestFlight has `production`: it downloads an update when it starts, and uses it
from the start after that. A release on GitHub publishes there, so you do not have to.

So an app can be newer than your server, Clanki dev most of all. A screen that needs something your
server does not have yet then shows "The server gave an answer that Clanki cannot read." or an error that
the server gives. Update your server, or load an older update in Clanki dev.

An app only takes updates with its own major and minor version, which Expo calls the runtime version. Raise
the minor version when the native app changes: a package with native code, `app.json`, or anything in
`app.config.ts` but comments. After that, installed apps need a new build before they get updates again.
CI fails when you forget it. To check it yourself, after a commit:

```bash
pnpm --filter @clanki/mobile check:runtime-version origin/main
```

An update replaces the code of an app that is signed in to your Clanki. Whoever can publish to your
project on expo.dev can do that, so protect that account with two-factor authentication, and treat an
access token for it like a password. The app asks for updates over HTTPS at the address of your project
and nowhere else. Updates have no signature of their own.

### Once, before the first time

You need a paid Apple Developer account, a free account on [expo.dev](https://expo.dev/signup), and
Xcode 26 or later, fastlane and CocoaPods on your Mac (`brew install fastlane cocoapods`).

1. Sign in to Expo:

   ```bash
   pnpm --filter @clanki/mobile eas login
   ```

2. Make the project on expo.dev. Answer yes to creating it:

   ```bash
   pnpm --filter @clanki/mobile eas init
   ```

   This writes your account name and a project ID to `app.json`. Commit both. They are not secret:
   without your sign-in, nobody can do anything with them.

3. Run `release:ios` as above. The first time, EAS asks:
   - to sign in to your Apple account, with the code that Apple sends you. Your Mac's keychain keeps
     the password, not Expo.
   - to make a distribution certificate and a provisioning profile: yes.
   - to set up push notifications for the project, and to generate an Apple Push Notifications key: yes
     to both.
   - to make an App Store Connect API key, with which later uploads need no Apple sign-in: yes.

   It then registers `ai.clanki.app` and makes the app in App Store Connect. It also makes a group
   for internal testers, "Team (Expo)", with the admins of your Apple team, so with you in it.

4. Install [TestFlight](https://apps.apple.com/app/testflight/id899247664) on your iPhone, signed in
   with the same Apple account, and accept the invitation.

Internal testers get each build without a review by Apple. A build works for 90 days.

### Once, before the first development app

Do steps 1 and 2 above first. Apple lets a build outside of TestFlight run only on iPhones that you
registered.

1. Register your iPhone. Sign in to your Apple account when EAS asks, choose "Website", open the link
   on the iPhone, and install the profile that it offers:

   ```bash
   pnpm --filter @clanki/mobile eas device:create
   ```

   With a new Apple Developer membership, Apple can take up to three days to accept the iPhone.

2. Run `build:dev` as above, in a terminal. The first time, EAS asks to sign in to your Apple account,
   to make or reuse a distribution certificate, which iPhones to include, and to set up push
   notifications: yes, and reuse the key if there is one. The development app needs its own answer,
   because it has its own ID, `ai.clanki.app.dev`.

3. On the iPhone, turn on Developer Mode under Settings, Privacy & Security, when iOS asks for it.

For another iPhone, do step 1 again, then `build:dev`, and include the new iPhone when EAS asks.

Updates need no setup: the channels, the address and the runtime version are in `eas.json` and
`app.config.ts`, so you can skip `eas update:configure`. EAS makes a channel at the first build with it.

### If something fails

- **You did not get an invitation:** in App Store Connect, open Clanki, then TestFlight, and add
  yourself to a group under Internal Testing.
- **The app is called "Clanki (a1b2c3)" in App Store Connect:** another app has the name already. You
  can change it there. The name under the icon stays Clanki.
- **You would rather not build on your Mac:** `pnpm --filter @clanki/mobile eas build --platform ios
  --profile production --auto-submit` builds at Expo. This uploads the whole repository, except what
  Git ignores.

## What GitHub does by itself

- **A pull request that changes the app and has the label `ios-preview`** gets a comment with a QR code,
  which opens its JavaScript in Clanki dev. When it changes the native app, a second comment links to a
  development build of it. Each push updates both. Keep the label until you close the pull request,
  which also cleans up at Expo.
- **A merge into `main`** sends its JavaScript to Clanki dev. When the native app differs from that of
  the last update, it also makes a development build.
- **A release that you publish on GitHub** changes the app from TestFlight, and nothing else does. With
  the same major and minor version as the release that you published before it, its JavaScript goes to the
  installed apps as an update. Otherwise, and for the first release, a new build goes to TestFlight. The
  summary of the run says which, and why. A release of an older commit works the same, so it takes the
  app back to that code.
- When the build of a release fails, run it again before you publish the next one. That one would
  otherwise be an update for a build that nobody has.
- **"iPhone development build"** under Actions makes a development build of any branch, and shows the
  link in the summary of the run.

The builds run on your own Mac. The rest runs at Blacksmith, a service that runs GitHub jobs: it gets the
code, and the jobs that publish and clean up updates there use your token of Expo.

### Once, to turn on updates, previews and releases

This needs no Mac. Put Clanki dev on your iPhone first, as above: that also makes the channel.

1. Make an access token on expo.dev, under Account settings, Access tokens. Save it as a secret of the
   repository, and paste the token when `gh` asks for it:

   ```bash
   gh secret set EXPO_TOKEN --repo clanki-ai/ontology
   ```

   Everyone who can push to this repository can then use the token, and so send code to your installed
   apps.

2. Turn it on:

   ```bash
   gh variable set IOS_UPDATES --body on --repo clanki-ai/ontology
   ```

Until builds are on too, a release that needs a build only says so, and you run `release:ios` yourself.

### Once, to turn on builds

Do the lists above first, also the one for TestFlight: on GitHub, nobody can answer the questions that
EAS asks the first time.

1. Look up the Apple ID of the app, a number, in App Store Connect under Clanki, App Information. Commit
   it to `eas.json`, or a release cannot find the app:

   ```json
   "submit": { "production": { "ios": { "ascAppId": "1234567890" } } }
   ```

2. Add the Mac as a runner: on GitHub under Settings, Actions, Runners, New self-hosted runner, choose
   macOS and ARM64, and run the commands that it shows on that Mac, in a new folder. Keep the standard
   labels. Then let it start with the Mac:

   ```bash
   ./svc.sh install && ./svc.sh start
   ```

   A Mac that runs jobs for another repository can do both, with a second runner in its own folder. It
   needs Xcode, fastlane and CocoaPods, like your own.

3. Turn it on:

   ```bash
   gh variable set IOS_BUILDS --body on --repo clanki-ai/ontology
   ```

To test it, run "iPhone development build" from the Actions tab.
