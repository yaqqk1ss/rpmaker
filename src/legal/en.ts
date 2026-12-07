import type { LegalSet } from './types';

export const legalEn: LegalSet = {
  terms: {
    title: 'Terms of Use',
    intro: 'These terms are an agreement between you and RPMaker. By signing up or using the app, you confirm that you have read and accept them.',
    sections: [
      { h: '1. What RPMaker is', p: ['RPMaker is an app for creating and editing Minecraft: Java Edition resource packs, plus a gallery of packs shared by users.'] },
      { h: '2. Your account', p: [
        '• You must be at least 16 to use RPMaker. If you are younger, you need permission from a parent or legal guardian.',
        '• Use a real email address and don’t share your password. The account owner is responsible for activity in the account.',
        '• Your nickname must not impersonate RPMaker staff, another person or a brand, and must not be offensive.',
        '• You can delete your account at any time from your profile.',
      ] },
      { h: '3. Plans and payment', p: [
        '• Starter is free: up to {free} new packs per day.',
        '• Pro is {pro} per month: up to {proLimit} new packs per day, hiding packs from the gallery, downloading and saving gallery packs, HD textures.',
        '• Resetting the daily limit costs {reset}, one-off.',
        '• Payments are handled by our payment partner, shown on the checkout page. The subscription renews automatically until you cancel; after cancelling, Pro stays active until the end of the paid period.',
        '• Refunds follow the Refund Policy.',
      ] },
      { h: '4. Your packs and the gallery', p: [
        '• You keep the rights to your work.',
        '• Packs are public by default: everyone can see them in the gallery and on your profile. Pro users can hide packs.',
        '• By publishing a pack, you allow other RPMaker users to view, rate, download and save a copy to their library, free of charge, for personal non-commercial use in Minecraft. This permission lasts while the pack is published.',
        '• You confirm you have the rights to everything you publish.',
      ] },
      { h: '5. What is not allowed', p: [
        '• Publishing other people’s packs unchanged or passing off someone else’s work as your own.',
        '• Infringing copyright or publishing illegal, offensive, sexual or violent content.',
        '• Trying to hack the app, bypass limits or payment, guess passwords or disrupt the service.',
        '• Creating accounts in bulk or to get around a ban.',
      ] },
      { h: '6. Moderation', p: ['We may hide or remove content and restrict or ban accounts that break these terms. Where possible, we will tell you why. If you disagree, contact support.'] },
      { h: '7. Minecraft', p: [
        'RPMaker is not affiliated with Mojang Studios or Microsoft. Minecraft is a trademark of Mojang Synergies AB.',
        'Original game textures are downloaded from Mojang’s servers to your device for personal use. When using them, you follow the Minecraft EULA and Minecraft Usage Guidelines. Packs based on Mojang textures may not be sold.',
      ] },
      { h: '8. Liability', p: [
        'The app is provided “as is”. We work hard to keep it running but can’t guarantee it is error-free. Keep backups of important packs — the Download button makes a .zip.',
        'Nothing in these terms limits your statutory rights as a consumer.',
      ] },
      { h: '9. Changes', p: ['We may update these terms. For significant changes, we’ll notify you in the app and ask you to accept the new version. If you don’t agree, you can delete your account.'] },
      { h: '10. Governing law', p: ['These terms are governed by the law of the country where the RPMaker operator is registered. If you are an EU consumer, you keep the mandatory protections of your country’s law.'] },
      { h: '11. Contact', p: ['Telegram: @{telegram}', 'Email: {email}'] },
    ],
  },

  privacy: {
    title: 'Privacy Policy',
    intro: 'This explains what data RPMaker collects, why, and what you can do about it. We only collect what the app needs to work.',
    sections: [
      { h: '1. Who is responsible', p: ['The RPMaker operator. For data questions: {email} or Telegram @{telegram}.'] },
      { h: '2. What data', p: [
        '• Account: email, nickname, profile picture, plan, sign-up date. Your password is never stored — only a strong hash of it (PBKDF2).',
        '• Content: packs, textures, names, descriptions, pack ratings.',
        '• Settings and consents: language, your cookie banner choice, the date you accepted the documents, newsletter consent, daily limit counter.',
        '• Payments: card details are processed by our payment partner and never reach us — we only receive the subscription status and amount.',
      ] },
      { h: '3. Where it is stored', p: [
        'Right now your account and packs are stored on your device (in the app’s storage). Public packs, nickname, profile picture and ratings are visible to other users.',
        'When we connect a server, data will be stored with a cloud provider. We will update this policy and notify you in the app before that happens.',
      ] },
      { h: '4. Why and on what basis', p: [
        '• Running your account, packs and the gallery — performance of our agreement (the Terms).',
        '• Protecting against hacking and abuse, limiting login attempts — our legitimate interest.',
        '• Newsletter — only with your consent, which you can withdraw in your profile.',
        '• Payment records — legal obligations.',
      ] },
      { h: '5. Who receives it', p: [
        '• Mojang (Microsoft): when textures are downloaded, the app contacts their servers, which see your IP address.',
        '• Our payment partner — when you pay.',
        '• An email provider — if you opted into the newsletter or contact support.',
        'We don’t sell data or share it with advertisers.',
      ] },
      { h: '6. How long we keep it', p: ['As long as your account exists. When you delete your account, we delete your profile, packs, ratings and consents. Payment records are kept as long as the law requires.'] },
      { h: '7. Your rights', p: [
        '• Find out what data we hold and get a copy (packs — via Download).',
        '• Correct your data (nickname and picture — in your profile).',
        '• Delete your account and all data — the Delete account button in your profile.',
        '• Withdraw newsletter consent and object to processing.',
        '• Complain to your country’s data protection authority.',
      ] },
      { h: '8. Children', p: ['RPMaker is meant for users aged 16 and over. Younger users need parental consent. If you are a parent and believe your child signed up without consent, contact us and we’ll delete the account.'] },
      { h: '9. Security', p: ['Passwords are stored only as hashes, login attempts are limited and the app runs in an isolated environment. No system is 100% secure, but we take every reasonable step to protect your data.'] },
      { h: '10. Changes', p: ['We’ll notify you in the app about significant changes to this policy.'] },
    ],
  },

  refund: {
    title: 'Refund Policy',
    intro: 'In short: you can cancel any time, and if something goes wrong, we’ll give your money back.',
    sections: [
      { h: '1. Cancelling Pro', p: ['You can cancel Pro at any time. You won’t be charged again, and Pro stays active until the end of the paid period.'] },
      { h: '2. 14-day refunds', p: [
        'Pro is a digital service that starts as soon as you pay. When buying, you agree to immediate access and acknowledge that this may mean losing the statutory 14-day right of withdrawal.',
        'Even so, if you haven’t used any Pro features within 14 days of your first payment, we’ll refund you in full — just contact support.',
      ] },
      { h: '3. Daily limit reset', p: ['A {reset} limit reset is applied immediately, so it can’t be refunded once used — unless there was a technical error.'] },
      { h: '4. Errors and double charges', p: ['If you were charged twice, Pro didn’t activate or the reset didn’t work, we’ll refund you or fix the problem.'] },
      { h: '5. How to request a refund', p: [
        'Message us on Telegram @{telegram} or at {email}. Include your account email and the date and amount of the payment.',
        'We reply within 5 business days. Refunds go back to the original payment method via our payment partner; how fast they arrive depends on your bank.',
      ] },
      { h: '6. When we may refuse', p: ['In cases of abuse: repeated purchases just to get refunds, accounts banned for breaking the terms, or payment fraud.'] },
    ],
  },

  cookies: {
    title: 'Cookie Policy',
    intro: 'RPMaker is a desktop app. Instead of regular cookies, it stores small amounts of data in local storage (localStorage and IndexedDB). Here’s what and why.',
    sections: [
      { h: '1. Necessary', p: [
        'The app can’t work without these, so they can’t be turned off:',
        '• signing in (session);',
        '• interface language and your cookie banner choice;',
        '• packs, the daily limit counter, protection against password guessing;',
        '• cache of original Minecraft textures.',
      ] },
      { h: '2. Analytics', p: ['Not used right now. If we add anonymous statistics (for example, which features are popular), they will only run after you agree in the banner.'] },
      { h: '3. Advertising', p: ['There are no advertising or tracking cookies, and none are planned.'] },
      { h: '4. Managing your choice', p: ['You can change your choice at any time via “Cookie settings” at the bottom of the page. To delete all data, use Delete account in your profile or uninstall the app together with its data.'] },
    ],
  },

  rules: {
    title: 'Public Resource Pack Rules',
    intro: 'These rules cover what others see in the gallery: your pack’s name, description and screenshots. They add to the Terms of Use.',
    sections: [
      { h: '1. Screenshots and pack photos', p: [
        '• A screenshot must show your actual resource pack — a gameplay screen, inventory, or a texture comparison.',
        '• Every new screenshot is reviewed by a moderator before it appears in the gallery. While review is pending, others see a placeholder instead — you still see the file itself with its status in your profile.',
        '• If a screenshot breaks these rules, a moderator rejects it and it disappears from the public gallery. Content that breaks the rules may be removed without notice.',
      ] },
      { h: '2. What’s not allowed in a screenshot', p: [
        '• Nudity, sexual content, extreme violence or gore.',
        '• Hate speech, discrimination, or symbols of banned organizations.',
        '• Other people’s personal data: names from someone else’s chat, addresses, phone numbers, or another account’s screen shown without consent.',
        '• Advertising for third-party services, cheats, malware, or links.',
        '• Content unrelated to the pack (random images, memes with no pack on screen).',
      ] },
      { h: '3. Name and description', p: ['Same limits as for screenshots: no insults, advertising, or other people’s personal data. An admin may hide the whole pack if the violation isn’t limited to the image.'] },
      { h: '4. Appeals', p: ['If a moderator rejected your content by mistake, contact support (Telegram @{telegram} or {email}) and name the pack.'] },
    ],
  },
};
