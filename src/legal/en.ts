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
      { h: '4. Pixels (in-app currency)', p: [
        '• Pixels (px) are RPMaker’s virtual in-app currency. They are earned by being active in the app: a daily bonus, voting and prizes in contests, one-time achievements, a reward for an invited friend and gifts from the team.',
        '• Pixels are not sold for money, have no cash value, cannot be withdrawn, transferred to other users or exchanged for money. They are not electronic money, only a way to unlock features inside RPMaker.',
        '• Pixels can be exchanged for Pro time at the prices shown in your profile. Pro from Pixels works like a purchased one but does not renew by itself, and the reserve of such Pro is capped at the maximum shown in your profile.',
        '• Pixels can also be spent on profile badges and frames and on featuring your own pack in the gallery for a day. These purchases are tied to your account, cannot be transferred or refunded and may be turned off or replaced. Featuring a pack does not guarantee views or downloads.',
        '• We grant the reward for an invited friend when the friend signs up with your link, confirms their email and creates their first pack. Friend rewards are capped at the number shown in your profile. You must not invite yourself, your own extra accounts or people for payment.',
        '• An exchange cannot be undone: spent Pixels are not returned.',
        '• We may change prices, reward amounts and contest rules. Saved Pixels do not guarantee any exchange in the future.',
        '• You must not earn Pixels unfairly: with several accounts, by inflating votes or by bypassing limits. We may cancel such rewards, reset the balance, freeze the wallet and ban the account. Contest prizes are paid after an administrator’s check.',
        '• When you delete your account, your Pixels and any remaining Pro from Pixels are lost without compensation.',
      ] },
      { h: '5. Your packs and the gallery', p: [
        '• You keep the rights to your work.',
        '• Packs are public by default: everyone can see them in the gallery and on your profile. Pro users can hide packs.',
        '• By publishing a pack, you allow other RPMaker users to view, rate, download and save a copy to their library, free of charge, for personal non-commercial use in Minecraft. This permission lasts while the pack is published.',
        '• You confirm you have the rights to everything you publish.',
        '• A Pro user can open their own pack for shared editing through a link. Everything guests draw or add in that session becomes part of the host’s pack, and the rights to the pack stay with the host. The host can end the session at any time. Guests cannot delete textures, or export or publish someone else’s pack. Only invite people you trust, and do not draw in someone else’s pack anything you have no rights to.',
      ] },
      { h: '6. What is not allowed', p: [
        '• Publishing other people’s packs unchanged or passing off someone else’s work as your own.',
        '• Infringing copyright or publishing illegal, offensive, sexual or violent content.',
        '• Trying to hack the app, bypass limits or payment, guess passwords or disrupt the service.',
        '• Creating accounts in bulk or to get around a ban.',
      ] },
      { h: '7. Moderation', p: ['We may hide or remove content and restrict or ban accounts that break these terms. Where possible, we will tell you why. If you disagree, contact support.'] },
      { h: '8. Minecraft', p: [
        'RPMaker is not affiliated with Mojang Studios or Microsoft. Minecraft is a trademark of Mojang Synergies AB.',
        'Original game textures are downloaded from Mojang’s servers to your device for personal use. When using them, you follow the Minecraft EULA and Minecraft Usage Guidelines. Packs based on Mojang textures may not be sold.',
      ] },
      { h: '9. Liability', p: [
        'The app is provided “as is”. We work hard to keep it running but can’t guarantee it is error-free. Keep backups of important packs — the Download button makes a .zip.',
        'Nothing in these terms limits your statutory rights as a consumer.',
      ] },
      { h: '10. Changes', p: ['We may update these terms. For significant changes, we’ll notify you in the app and ask you to accept the new version. If you don’t agree, you can delete your account.'] },
      { h: '11. Governing law', p: ['These terms are governed by the law of the country where the RPMaker operator is registered. If you are an EU consumer, you keep the mandatory protections of your country’s law.'] },
      { h: '12. Contact', p: ['Telegram: @{telegram}', 'Email: {email}'] },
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
        '• Pixels: wallet balance, transaction history, contest entries and votes, purchases, achievements, your invite link and who invited you.',
        '• Shared editing: records of sessions and participants (who, when and in which pack). The contents of textures you edit together are relayed between participants through a real-time service and are saved only in the host’s pack.',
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
      { h: '1. Cancelling Pro', p: ['You can cancel Pro at any time: profile → “Manage subscription” → “Turn off auto-renewal”. You won’t be charged again, and Pro stays active until the end of the paid period.'] },
      { h: '2. 14-day refunds', p: [
        'Pro is a digital service that starts as soon as you pay. When buying, you agree to immediate access and acknowledge that this may mean losing the statutory 14-day right of withdrawal.',
        'Even so, within 14 days of your first payment you can get a full refund right in your profile: “Manage subscription” → “Get a refund”. Pro switches off immediately and the subscription is canceled. The self-service refund is available once; for anything else, contact support.',
      ] },
      { h: '3. Daily limit reset', p: ['A {reset} limit reset is applied immediately, so it can’t be refunded once used — unless there was a technical error.'] },
      { h: '4. Errors and double charges', p: ['If you were charged twice, Pro didn’t activate or the reset didn’t work, we’ll refund you or fix the problem.'] },
      { h: '5. How to request a refund', p: [
        'Message us on Telegram @{telegram} or at {email}. Include your account email and the date and amount of the payment.',
        'We reply within 5 business days. Refunds go back to the original payment method via our payment partner; how fast they arrive depends on your bank.',
      ] },
      { h: '6. When we may refuse', p: ['In cases of abuse: repeated purchases just to get refunds, accounts banned for breaking the terms, or payment fraud.'] },
      { h: '7. Pixels', p: [
        'Pixels have no cash value and are not refunded. Pro obtained with Pixels is not refunded either, because it was not paid for with money. If a technical error spent your Pixels without activating Pro, we will restore them.',
      ] },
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
      { h: '2. Analytics and advertising', p: ['There are no analytics, advertising or tracking cookies. If we ever add anonymous statistics, they will only run after you agree in the banner.'] },
      { h: '3. Managing', p: ['This list is always available via “Cookie settings” at the bottom of the page. To delete all data, use Delete account in your profile or uninstall the app together with its data.'] },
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
      { h: '5. Contests', p: [
        '• Enter only your own original pack: not a copy from the gallery and not someone else’s work.',
        '• Do not ask for votes through multiple accounts, vote swaps or bots. Votes from suspicious accounts are not counted.',
        '• An administrator may disqualify an entry, cancel a contest or reject a prize if the rules are broken.',
      ] },
    ],
  },

  partner: {
    title: 'Partner Program',
    intro: 'These terms apply to participants of the RPMaker partner program and supplement the Terms of Use. The program is voluntary and does not create an employment or agency relationship.',
    sections: [
      { h: '1. Becoming a partner', p: [
        'An account becomes a partner only by decision of the RPMaker team. We issue a personal code and a link like “site?ref=code”, plus a “Partner” tag and a “Partner” tab in your profile.',
        'While the account is a partner account, it has Pro features. When the partnership ends they go away, unless the account has its own paid subscription.',
        'We may decline participation without giving a reason.',
      ] },
      { h: '2. What counts as a sign-up', p: [
        '• A person signed up through your link or entered your code at sign-up, and confirmed their email.',
        '• A sign-up without a confirmed email is not counted.',
        '• One person, one account. Your own or fake accounts, repeat sign-ups and sign-ups with disposable addresses are not counted.',
        'The code cannot be changed after a person signs up: it stays tied to whoever invited them.',
      ] },
      { h: '3. Reward', p: [
        '• You receive a fixed amount for each counted sign-up and a separate amount for each invited person who subscribes to Pro.',
        '• Current rates are shown in the “Partner” tab. We may change the rates: new rates apply only to sign-ups and subscriptions after the change, amounts already earned are not recalculated.',
        '• Amounts in the tab are estimates. The final calculation is confirmed at payout.',
      ] },
      { h: '4. Withdrawing funds', p: [
        '• Withdrawal is available once the available amount reaches {minPayout}.',
        '• Submit a request in the “Partner” tab and choose PayPal or a bank card and enter the details. Payouts are made manually.',
        '• The requested amount is deducted from your balance right away, and new sign-ups keep accruing.',
        '• Payment-system and bank fees, and exchange-rate differences, are on the recipient’s side.',
      ] },
      { h: '5. Ending the partnership', p: [
        'You can end the partnership at any time with the “End partnership” button in the “Partner” tab.',
        '• If your balance is {minPayout} or more, you can request “withdraw and end”. The partnership ends once we mark the payout as paid. From the moment you submit such a request, new sign-ups and subscriptions are not credited — those amounts are forfeited.',
        '• If your balance is below {minPayout}, the partnership ends immediately and the accumulated amount is not paid out because it does not reach the minimum.',
        'We may end the partnership if these terms or the Terms of Use are violated.',
      ] },
      { h: '6. What is not allowed', p: [
        '• Gaming the system: fake or other people’s emails, your own accounts, automated sign-ups, paid “incentivised” sign-ups.',
        '• Spam or messages to people who did not ask for them; false promises about RPMaker; pretending to be the team.',
        '• Using the RPMaker brand as if you were its official representative.',
        'For violations we may cancel earnings, refuse payout and end the partnership.',
      ] },
      { h: '7. Refunds', p: ['If an invited person’s subscription is refunded under the Refund Policy, the reward for it is cancelled. If it has already been paid out, the amount is deducted from future earnings.'] },
      { h: '8. Taxes', p: ['You are responsible for taxes on your own income. RPMaker is not a tax agent.'] },
      { h: '9. Changes and contact', p: [
        'We may change the program terms; we will announce material changes in the app.',
        'Questions about the program — Telegram @{telegram} or {email}.',
      ] },
    ],
  },
};
