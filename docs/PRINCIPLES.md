# How we decide things in Charis

## Product

- Charis helps people buy less and wear more. "Don't buy it" is a good answer.
- Start from clothes the person owns. Never suggest something they already have.
- Show the reason behind every verdict, so people can disagree with it.
- Sample content is always labelled as a sample. AI try-ons are always labelled as AI.

## Design

- Plain words. If a friend wouldn't say it, change it.
- No empty first screens: show what the page is for, or how to start.
- Anything slow says what it's doing. If the AI is down, a simpler answer still appears.
- Targets: a page is ready in 8 seconds, an AI answer in 25. `scripts/judge-check.mjs` measures both.

## Security and privacy

- Try-ons need the consent of the adult in the photo. The photo isn't kept.
- A try-on picture is only saved when the person asks, and they can delete it.
- Demo accounts and real people never see each other's posts. Demos are wiped after a day.
- Keys stay on the server. Paid actions have limits for each person and each day.
