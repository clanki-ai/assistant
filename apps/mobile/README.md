# Clanki for iPhone

A native app that talks to your own Clanki. [AGENTS.md](../../AGENTS.md) says how to run it in the
Simulator.

## Send a new version to TestFlight

```bash
pnpm --filter @clanki/mobile release:ios
```

This builds the app on your Mac and sends it to TestFlight, where it appears after about 15 minutes.
Every build gets the next build number by itself. Raise `version` in `app.config.ts` when you want
the app to show a new version.

What leaves your Mac: your source code does not. EAS, a service of Expo, gets the finished app and
passes it on to Apple. It also keeps the certificate and the keys that sign and upload the app.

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

### If something fails

- **You did not get an invitation:** in App Store Connect, open Clanki, then TestFlight, and add
  yourself to a group under Internal Testing.
- **The app is called "Clanki (a1b2c3)" in App Store Connect:** another app has the name already. You
  can change it there. The name under the icon stays Clanki.
- **You would rather not build on your Mac:** `pnpm --filter @clanki/mobile eas build --platform ios
  --profile production --auto-submit` builds at Expo. This uploads the whole repository, except what
  Git ignores.
