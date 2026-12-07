"use strict";

/* ---------------------------------------------------------------------------
   G.I.L.L. STORY AND MISSION DATA

   Everything a player reads lives here, so the story and the missions can be
   rewritten without touching the game. Mirrors the G.I.L.L. Story Bible doc.

   MISSIONS  one per song on Good Intentions Last Longest, played in order.
             Each mission lights up a group of quadrants in the city. Every
             quadrant holds one PART of the song. Finish a quadrant's task and
             its part joins the mix, so the order you play them in is the order
             the song builds up: you produce it.

   PARTS     Until the real stems are ready, the song is split into four parts
             by sound (low end, body, melody, shine). To use real stems, give a
             mission `stems: [{ name: "Drums", src: "url" }, ...]`, one per
             quadrant, all the same length.

   FOCUS     a mission can set what each of its quadrants asks for (`focus`, one per
             quadrant). Kinds: explore (a townsperson's clue), sneak (drones and
             searchlights), fight (an arena with waves), race (over the rooftops),
             rubble (clear it with the townsfolk), help (fetch what someone needs),
             blind (patrols you can't see), copies (find the real Zora), pads and
             piano (music puzzles), chase (catch what took her, in the water).

   THEME     wobble (Selina), grey (That Juice), water (Thinking of You).

   BEAT      bpm, offset (seconds to the first beat) and sections (seconds where
             the song changes section). Left out, they are worked out from the
             song when it loads; the guesses show in the browser console.

   DISTRICTS the parts of the city from Feelz Run, each with its own ground and buildings:
               lc  the Lower City: dusty, broken asphalt and packed dirt
               mc  the Middle City: cold grey concrete slabs
               uc  the Upper City: clean polished stone, where the Circle sits
               rc  the Restored City: gardens, grass and old paving
               de  the Desert: sand, out past the East Gate
             Each quadrant names its `district`; change it and the ground follows.

   QUADRANTS the 12 blocks of the city. `grid` is (column, row) on the map.
             `focus` is the kind of task the quadrant gives:
               explore  find the part somewhere in the quadrant
               sneak    reach the part without being seen
               fight    clear the guards, the part drops when they're down
               race     step in the ring, reach the part before the clock runs out
--------------------------------------------------------------------------- */

window.GILL_STORY = {
  title: "G.I.L.L.",
  subtitle: "Good Intentions Last Longest",
  artist: "Big Feelz",

  speakers: {
    Koda:      { colour: "#f2b544" },
    Zora:      { colour: "#d58cff" },
    Neighbour: { colour: "#9fd3ff" },
    Handler:   { colour: "#ff6b5a" },
    Vane:      { colour: "#ff6b5a" },
    Nyoka:     { colour: "#7fe39a" },
    Jabari:    { colour: "#ffb37a" },
    "":        { colour: "#cfcfcf" }
  },

  quadrants: [
    { id: "q01", name: "Vilakazi Street",      grid: [0, 0], focus: "explore", tint: 0x6b5a48, district: "lc" },
    { id: "q02", name: "Maboneng",  grid: [1, 0], focus: "sneak",   tint: 0x5a5f6e, district: "lc" },
    { id: "q03", name: "Park Station",    grid: [2, 0], focus: "explore", tint: 0x6e5a5a, district: "mc" },
    { id: "q04", name: "Randburg",     grid: [3, 0], focus: "race",    tint: 0x5e6b4f, district: "mc" },
    { id: "q05", name: "Hatfield",   grid: [3, 1], focus: "sneak",   tint: 0x4f5e6b, district: "mc" },
    { id: "q06", name: "Union Buildings", grid: [2, 1], focus: "fight",   tint: 0x6b4848, district: "uc" },
    { id: "q07", name: "Monte Sole",   grid: [1, 1], focus: "explore", tint: 0x5f5a6e, district: "rc" },
    { id: "q08", name: "The Twin Stacks",   grid: [0, 1], focus: "fight",   tint: 0x4f4f5e, district: "lc" },
    { id: "q09", name: "Cosmos City",    grid: [0, 2], focus: "sneak",   tint: 0x6e6248, district: "lc" },
    { id: "q10", name: "Fifty Tower",   grid: [1, 2], focus: "race",    tint: 0x48606b, district: "mc" },
    { id: "q11", name: "Old Ridge Tower",     grid: [2, 2], focus: "fight",   tint: 0x5a486e, district: "uc" },
    { id: "q12", name: "Mall of the Sun",     grid: [3, 2], focus: "explore", tint: 0x6b3f3f, district: "de" }
  ],

  // The placeholder parts, until a mission has real stems.
  defaultParts: ["Low end", "Body", "Melody", "Shine"],

  missions: [
    { song: "Hold Me Down",    trackId: "87704d25-a756-4810-a3b2-e9463d8eb97b", quadrants: ["q01", "q02", "q07", "q08"],
      focus: ["explore", "sneak", "race", "fight"],
      cutscene: "opening",
      bpm: null, offset: null, sections: null,
      goal: "The Circle took Zora when the Veil broke. Search the first four places and bring the song back together." },
    { song: "Selina",          trackId: "b1be1034-20f0-4829-a12d-23200e805d69", quadrants: ["q03", "q04", "q05", "q06"],
      focus: ["sneak", "sneak", "sneak", "sneak"], theme: "wobble", cutscene: "broadcast",
      bpm: null, offset: null, sections: null,
      goal: "The Circle's Veil Emitters bend the streets. You keep seeing her everywhere. Get through without being seen." },
    { song: "Put It On Me",    trackId: "476e10c7-8465-4c14-9345-81be91aafa8a", quadrants: ["q09", "q10", "q11", "q12"],
      focus: ["rubble", "rubble", "rubble", "rubble"], grants: "superspeed", noBoost: true, cutscene: "emitters",
      bpm: null, offset: null, sections: null,
      goal: "The Veil came down in pieces. Clear the way to her trail and help the people stuck behind the rubble." },
    { song: "Free ride",       trackId: "9becf0b9-dd08-4c2b-afac-503f9462c3f0", quadrants: ["q02", "q03", "q06", "q07"],
      focus: ["race", "race", "race", "race"],
      bpm: null, offset: null, sections: null,
      goal: "The streets are open and you're faster than ever. Race the song." },
    { song: "Where You Dey",   trackId: "de00fb92-df32-40cc-9b64-23818efedc68", quadrants: ["q04", "q05", "q11", "q12"],
      focus: ["explore", "explore", "explore", "explore"],
      cutscene: "vision",
      bpm: null, offset: null, sections: null,
      goal: "Search for her. Every clue counts." },
    { song: "Baddest",         trackId: "871cfb08-a17b-46ed-a1f8-624810a66087", quadrants: ["q06", "q08", "q09", "q11"],
      focus: ["fight", "fight", "fight", "fight"], cutscene: "vane",
      bpm: null, offset: null, sections: null,
      goal: "Commander Vane's wardens hold this ground. Fight your way through." },
    { song: "To My Angels",    trackId: "8811396e-9f2d-47ac-970f-e9c645348f8d", quadrants: ["q01", "q07", "q09", "q10"],
      focus: ["help", "help", "help", "help"], calm: true,
      cutscene: "neighbours",
      bpm: null, offset: null, sections: null,
      goal: "The people of the city have your back. Help them and they'll help you." },
    { song: "Not at All",      trackId: "ba0c4b70-7da8-475f-9fa8-a3a83e1979b4", quadrants: ["q02", "q05", "q08", "q12"],
      focus: ["blind", "blind", "blind", "blind"], noDrones: true,
      bpm: null, offset: null, sections: null,
      goal: "You can't see the patrols here. Follow what the neighbours tell you and slip through." },
    { song: "Can't Copy You",  trackId: "f82186d2-8a76-4377-b7d8-e50837459d9c", quadrants: ["q03", "q06", "q10", "q11"],
      focus: ["copies", "pads", "piano", "copies"], motif: [0, 4, 7, 9, 7], cutscene: "jabari",
      puzzleClues: ["Scratched into the pads: \"Where the river runs grey, follow the colour.\"", "Inside the piano lid, in her handwriting: \"The water remembers.\""],
      bpm: null, offset: null, sections: null,
      goal: "The Circle sends copies of her. They look like Zora, but they aren't. Trust what you know." },
    { song: "That Juice",      trackId: "70dc6426-0b9a-4209-85f5-1ce7016a8774", quadrants: ["q04", "q09", "q10", "q12"],
      focus: ["race", "explore", "fight", "sneak"], theme: "grey", outro: "sink",
      bpm: null, offset: null, sections: null,
      goal: "The closer you get, the more colour comes back. Keep going." },
    { song: "Thinking of You", trackId: "effed5a5-cc3a-431f-943e-8546863df254", quadrants: ["q05", "q07", "q11", "q12"],
      focus: ["chase", "chase", "chase", "chase"], theme: "water", calm: true, noBoost: true,
      cutscene: "tower",
      bpm: null, offset: null, sections: null,
      goal: "The water goes dark. Chase what took her." },
    { song: "Run",             trackId: "7305e3c4-d143-44c1-9c87-d8fc54564942", quadrants: ["q09", "q10", "q11", "q12"],
      focus: ["sneak", "race", "fight", "explore"],
      cutscene: "finalOpen", final: true,
      bpm: null, offset: null, sections: null,
      goal: "Old Ridge Tower. Bring the last song together and get Zora out through the Whispering Tunnels." },
    // Feelz Run songs: extra missions in the same city. They open once you've played Mission 1, one after another.
    { song: "Against The Storm", trackId: "c8c16939-4e59-4217-942e-d1e06fa860fd", quadrants: ["q01", "q08", "q09", "q02"], focus: ["explore", "fight", "sneak", "race"], extra: "Feelz Run",
      bpm: null, offset: null, sections: null,
      goal: "A storm is rolling over the townships. Find the four parts before it breaks." },
    { song: "Get Out The Way", trackId: "27c7681d-bbd1-40a0-a183-02dc773f54d9", quadrants: ["q04", "q10", "q03", "q12"], focus: ["race", "race", "race", "race"], extra: "Feelz Run",
      bpm: null, offset: null, sections: null,
      goal: "The streets are jammed. Race the song from one end of the city to the other." },
    { song: "Ghetto Gospel", trackId: "c92bccdd-5361-4a4e-9472-b188ad65ea19", quadrants: ["q01", "q07", "q09", "q08"], focus: ["help", "help", "explore", "help"], extra: "Feelz Run",
      bpm: null, offset: null, sections: null,
      goal: "The neighbours are rebuilding. Lend a hand and they will show you where the music went." },
    { song: "Blessings", trackId: "54a533b8-bcbc-424e-b130-0441bd7645c3", quadrants: ["q11", "q06", "q05", "q10"], focus: ["explore", "explore", "explore", "explore"], extra: "Feelz Run",
      bpm: null, offset: null, sections: null,
      goal: "Count your blessings. Every place has one hidden for you." },
    { song: "Chemistry", trackId: "054f6b34-20d5-43c7-80cc-ada5546fd14f", quadrants: ["q12", "q04", "q02", "q03"], focus: ["sneak", "explore", "sneak", "explore"], extra: "Feelz Run",
      bpm: null, offset: null, sections: null,
      goal: "Two sounds that belong together got pulled apart. Bring them back side by side." },
    { song: "God is My Woman", trackId: "b3994b14-6c2c-483a-82dc-66c1862a7502", quadrants: ["q07", "q06", "q11", "q01"], focus: ["explore", "help", "explore", "help"], extra: "Feelz Run",
      bpm: null, offset: null, sections: null,
      goal: "Follow the gold through the city. Help whoever you meet on the way." },
    { song: "Close to My Heart", trackId: "0ca7051b-8e16-41f8-b762-2214547cf0d6", quadrants: ["q02", "q09", "q12", "q07"], focus: ["sneak", "sneak", "explore", "sneak"], extra: "Feelz Run",
      bpm: null, offset: null, sections: null,
      goal: "Keep it close and keep it quiet. The wardens are listening tonight." },
    { song: "Patience", trackId: "88e496bf-0a85-484b-85a9-892b0f38a350", quadrants: ["q05", "q08", "q03", "q10"], focus: ["explore", "explore", "help", "explore"], extra: "Feelz Run",
      bpm: null, offset: null, sections: null,
      goal: "Slow down and look properly. The parts are where you least expect them." },
    { song: "Head's Up", trackId: "59434ad6-60de-4b38-8a6d-e745dd9d61f4", quadrants: ["q06", "q08", "q11", "q04"], focus: ["fight", "race", "fight", "race"], extra: "Feelz Run",
      bpm: null, offset: null, sections: null,
      goal: "Heads up: the wardens are out in force. Move fast and stand your ground." },
    { song: "I Pray", trackId: "6eb8937c-9570-4834-a0a5-12f7e404473f", quadrants: ["q01", "q05", "q07", "q12"], focus: ["explore", "help", "explore", "help"], extra: "Feelz Run",
      bpm: null, offset: null, sections: null,
      goal: "Visit the prayer points and the people near them. Every one has a piece of the song." },
    { song: "Letting off Steam", trackId: "4ae18100-f2ce-4839-8f14-705a7e01d9c8", quadrants: ["q10", "q04", "q09", "q02"], focus: ["race", "fight", "race", "fight"], extra: "Feelz Run",
      bpm: null, offset: null, sections: null,
      goal: "A long day. Run it off, then deal with whoever gets in the way." },
    { song: "My Brothers", trackId: "81f9e7fc-0bf6-4e30-8657-e4f009946b25", quadrants: ["q08", "q03", "q06", "q09"], focus: ["help", "fight", "help", "fight"], extra: "Feelz Run",
      bpm: null, offset: null, sections: null,
      goal: "Your brothers need you. Back them up across the city." },
    { song: "Roses & Butterflies", trackId: "bbf1b1fd-60d3-44b5-9742-30fd532cef8c", quadrants: ["q07", "q12", "q05", "q01"], focus: ["explore", "explore", "race", "explore"], extra: "Feelz Run",
      bpm: null, offset: null, sections: null,
      goal: "The gardens are blooming again. Find the song among the flowers." },
    { song: "Shine Olive Gem", trackId: "c1673fbf-f5f9-4e72-8af5-da4692ecfa86", quadrants: ["q11", "q10", "q12", "q06"], focus: ["sneak", "explore", "race", "fight"], extra: "Feelz Run",
      bpm: null, offset: null, sections: null,
      goal: "A gem that shines in the dark. Track it down across the upper city." },
    { song: "Thugs in Love", trackId: "8f0bffa5-8af7-4ee1-a22f-b14713a5a1a5", quadrants: ["q03", "q09", "q08", "q04"], focus: ["race", "sneak", "fight", "explore"], extra: "Feelz Run",
      bpm: null, offset: null, sections: null,
      goal: "Two crews, one song. Get every part before either of them does." }
  ],

  /* Story notes from the Story Bible and the JJ, Lumu & Timi series bibles. G.I.L.L. is the
     prequel: young Koda and Zora, years before Nuru Village and their children.
     The Circle took Zora: Koda and Zora together threaten the reality they built.
     Breaking the Veil made the world brighter and freed people; the Circle wants its order back.
     Director Nyoka runs the Circle from a distant control room. Commander Vane leads the wardens
     on the street. Dr. Jabari, Koda's partner from the Sun-Crystal Mines (under the Mall of the Sun),
     sold him out to the Circle; he is the one who strikes Koda in That Juice. The Veil Emitters
     are Circle pylons that drain colour and music. Old Ridge Tower is an old relay spire older
     than the city; the Whispering Tunnels under it run to the crystal veins, and are how Koda and
     Zora escape. Ending: they leave the city and, beyond the ridge, found Nuru Village (Season 1).
     Koda's brother is an ally.
     Ahead: 2 Selina wobbles like a hallucination; 3 rubble clearing that unlocks superspeed for 4;
     8 hidden patrols, guided by the community; 9 Zora copies and music puzzles; 10 grey world that
     gains colour, ending underwater; 11 the dark water chase. Voices: Steve C-SA (Koda), Cynth (Zora). */

  // Placeholder scenes. Each one shows as a single card until it is recorded.
  cutscenes: {
    opening: [
      { who: "Zora", say: "Koda, don't let go." },
      { who: "Koda", say: "I've got you." },
      { who: "", say: "The Veil breaks. When the light clears, she is gone." },
      { who: "Koda", say: "They took her. Somebody in this city knows where." }
    ],
    broadcast: [
      { who: "Nyoka", say: "People of the city. The Veil kept you calm. It kept you safe." },
      { who: "Nyoka", say: "One man broke it. Bring us Koda, and the music stops hurting." },
      { who: "Koda", say: "The music never hurt anybody." }
    ],
    emitters: [
      { who: "Neighbour", say: "Those pylons on the corners. Purple light. The flowers die near them." },
      { who: "Neighbour", say: "The Circle calls them Veil Emitters. Knock the rubble clear and they lose their hold." },
      { who: "Koda", say: "Then we clear it. All of it." }
    ],
    vane: [
      { who: "Vane", say: "Commander Vane. You've cost me eleven wardens and a good night's sleep." },
      { who: "Koda", say: "Give me Zora and you can have your night back." },
      { who: "Vane", say: "Director Nyoka wants you breathing. The Director never said unhurt." }
    ],
    jabari: [
      { who: "Jabari", say: "Koda. You look tired." },
      { who: "Koda", say: "Jabari. Last time I saw you, the mine came down on me." },
      { who: "Jabari", say: "And you walked out. You always do. The copies are mine, by the way. Good work, aren't they?" },
      { who: "Koda", say: "Not good enough. I'd know her anywhere." }
    ],
    vision: [
      { who: "Zora", say: "Follow the music. I'm still here." }
    ],
    neighbours: [
      { who: "Neighbour", say: "You're the one looking for the girl. Be careful who you ask." },
      { who: "Koda", say: "I'll ask everybody." }
    ],
    tower: [
      { who: "Koda", say: "The water's cold. I can't see her. But I know she's down here." },
      { who: "Zora", say: "The tunnels, Koda. Under the ridge. They whisper when you're close." }
    ],
    sink: [
      { who: "Jabari", say: "Sorry, old friend. It's business." },
      { who: "", say: "A blow from behind. Koda goes under." },
      { who: "", say: "Through the murk he sees it: something takes Zora down into the dark." },
      { who: "Koda", say: "Zora!" }
    ],
    finalOpen: [
      { who: "Vane", say: "You don't stop, do you." },
      { who: "Koda", say: "Not until she's home." },
      { who: "Nyoka", say: "Let him climb, Commander. Old Ridge Tower has a long way down." }
    ],
    found: [
      { who: "Zora", say: "You came." },
      { who: "Koda", say: "Always. Now run. The tunnels." }
    ],
    ending: [
      { who: "", say: "They came out past the ridge at sunrise, where the acacias start." },
      { who: "Zora", say: "We could stay here. Build something they can't take." },
      { who: "Koda", say: "Red clay. Solar flowers. A big old baobab for the kids." },
      { who: "Zora", say: "What kids?" },
      { who: "Koda", say: "Give it time." },
      { who: "", say: "Good intentions last longest. Years later, they called it Nuru Village." },
      { who: "", say: "To be continued." }
    ]
  },

  // What the people of the city say when Koda talks to them. Placeholder words.
  npcLines: [
    "They came at night. Nobody saw their faces.",
    "The Circle's pylons hum at night. My radio only plays static near them.",
    "Commander Vane walks these streets in person now. That's never good.",
    "Jabari? He used to work the Sun-Crystal Mines under the mall. Rich now. Funny, that.",
    "Old folks say the ridge tower was here before the city. Before anybody.",
    "There are tunnels under the ridge. My grandfather said they whisper.",
    "Keep your head down. The wardens don't ask twice.",
    "I heard music from the old tower. Sad music.",
    "The girl? Try the river side. And go quiet.",
    "Good intentions, son. They last longest.",
    "Wardens change shift when the song changes. Use it."
  ],

  // One-line tips, each shown once, the first time it matters.
  tips: {
    start:    "Each lit place on the map holds a part of the song. Go there, do its task, and the part joins the mix. No rush: the song plays until it's complete.",
    guard:    "Guards see in front of them. SNEAK keeps you quiet. Get behind one and press ACTION for a takedown.",
    seen:     "You've been seen. Fight with HIT, or run and break their line of sight.",
    explore:  "Talk to the people here. Follow their clue, and listen: the part gets louder as you get close.",
    sneak:    "Stay out of the searchlights and the guards' sight. Hide under awnings. If they spot you, the part moves.",
    fight:    "The arena gate shuts behind you. Survive every wave. Hit on the beat for double damage.",
    race:     "Step into the gold ring, then climb the rooftops. Reach each ring before the song moves into its next section.",
    jump:     "JUMP, then HIT in the air for a flying kick. Jump onto crates and rooftops to get up high.",
    shift:    "The guards change shift on the beat. While they look away, move.",
    mud:      "Mud washes you back. Jump from crate to crate to cross the river.",
    copies:   "Press ACTION by a Zora to hear her hum. Press it again to take her hand.",
    pads:     "The melody plays on the beat. Step on the pads in the same order.",
    rubble:   "Hold ACTION by a pile of rubble to clear it. With a helper close by it goes faster.",
    help:     "Talk to the people here. Do what they ask and they'll give you the part.",
    blind:    "You can't see these patrols. Ask the neighbour, remember the routes, then go.",
    chase:    "Something is moving in the water. Sprint to catch it.",
    theme_wobble: "Nothing holds still. Trust the guide arrow and keep low.",
    theme_grey:   "The colour comes back with every part you unlock.",
    theme_water:  "The water slows you down, and it gets darker as the song goes on.",
    boost:    "Hold BOOST to run at superspeed. It refills while you walk."
  }
};
