/* Sportsbook partners. A partner only shows up once its "url" is filled in with YOUR affiliate tracking link
   (you get these after the sportsbook's affiliate program approves you). Leave "url" empty to keep one hidden.
   Don't write bonus amounts here unless the partner's terms say you may: offers change and have legal wording. */
window.OFFERS = [
    { id: "draftkings", name: "DraftKings Sportsbook", blurb: "Bet on the games you're tracking.", url: "", states: "" },
    { id: "fanduel",    name: "FanDuel Sportsbook",    blurb: "Bet on the games you're tracking.", url: "", states: "" },
    { id: "betmgm",     name: "BetMGM",                blurb: "Bet on the games you're tracking.", url: "", states: "" },
    { id: "caesars",    name: "Caesars Sportsbook",    blurb: "Bet on the games you're tracking.", url: "", states: "" },
    { id: "fanatics",   name: "Fanatics Sportsbook",   blurb: "Bet on the games you're tracking.", url: "", states: "" }
];
/* Master switch: flip to false to hide every partner link and the Sportsbooks menu item. */
window.OFFERS_ON = true;
window.activeOffers = () => (window.OFFERS_ON ? (window.OFFERS || []).filter(o => /^https:\/\//.test(o.url || "")) : []);
