# G.I.L.L. later list

Build features we've agreed to do later. Tick each one off as it ships.

## Missions week (next)

- [ ] Rework every mission for the new world: start points, routes and targets placed at measured distances along the connected roads
- [ ] Mission 1: the first person you talk to should not appear the moment you land. Place them a walk away, along the road
- [ ] Missions and co-op use the same world look as free roam (the grass, the paving, the roads), not the old ground
- [ ] Stories: unforgettable missions and story beats for each part of the album
- [ ] Mission 2 (Selina) and the others: no more long empty drives. Puzzles, fights and chases on the way to each song part
- [ ] Every mission target checked on the ground so nothing sits where you can't reach it

## Steering wheel (next)

- [ ] Racing wheel support done properly: calibrate the wheel and pedals so accelerating and braking always work
- [ ] Keep the shoulder buttons on the indicators

## Rigging week (after missions)

- [ ] Rig every character for every vehicle, seat and couch so nobody looks out of place sitting or driving
- [ ] Riders on bikes and drivers in cars, checked while moving, not just parked

## Koda (next week)

- [ ] Koda's mask: match the character sheet, covering his whole cheek

## Fishing

- [ ] Boats for fishing, with proper seating positions (rower, passenger, fishing from the side)

## Title screen

- [ ] The other 6 posters (graded city scenes: station, skyline, street life, farm, township, lake)

## Co-op music

- [x] The host is the DJ: in a host's session only the host can play music
- [ ] Sharing music in co-op: if you like what the host is playing, save it to your own library in one press
- [ ] Show the guest what's playing (cover, song, artist) with a Save button

## Enforcers and people

- [ ] A stronger enemy system across the board: more enforcers, smarter patrols, real chases
- [ ] More people doing their roles: shop staff at tills and shelves, workers, vendors (no musicians at the till)

## Shops

- [ ] Supermarket: a real cart and till flow (take goods from the shelves, pay at the till)
- [ ] Arranging shelves and furniture in shops you own, with rotate on R / right stick in
- [ ] Mall of the Sun: walk in through the door with the stairs

## Street and world

- [ ] Landmark forecourts: train stations, petrol stations and shopping centres sit on a concrete base with a driveway off the street and parking for at least 2 cars, so they stand out. Built as its own pass, after a site check (the base must fit clear of roads, houses and other plots before anything is laid), and tested on screen first, so nothing clashes

- [ ] Station signs: swap the red "M" disc for a train symbol if it reads too much like another brand
- [ ] Music remembers mid-song, not only the last song

## Law and order

- [ ] A law system that steers players toward good: damaging people's property, cars or crops, and stealing get you chased by a cop car, arrested, driven to the station and timed out for a while
- [ ] Repeat offences mean longer time-outs, ending in a ban; reputation recovers with good behaviour. No harming animals anywhere in the game
- [ ] Role-play mode for friends in a room (cops and robbers and the like): nothing done in role-play counts against your reputation
- [ ] Not too strict: enough to show good and bad, always nudging toward good

## People that live here

- [ ] The full dialogue sheet: a wide, kid-friendly script of lines and conversations for every kind of person in the city (shopkeepers, drivers, farmers, cops, kids, elders, workers), ready for crowd-sourced voice actors
- [ ] Later, those recordings train the townspeople's AI so they have jobs, personalities, routines and conversations that make sense

## Feelz Radio

- [ ] Feelz Radio: replay the podcast episodes (already uploaded through Davu's account) like a radio station, with station effects and music breaks between segments. More output, no extra work

## Inside buildings

- [ ] The builder inside your own home (today: ACTION picks a piece up and puts it down, LB / RB turn it)
- [ ] Meshy models for the shop fittings: a glass-door drinks cooler and a vending machine (today they're drawn in code)

## The code-built world (the big one)

- [ ] Every building, interior fitting, prop, animal, crop, NPC body and road drawn in code, copied from the Meshy models so each one keeps its look. Cars, Koda and the other players stay as real 3D models (Meshy is better at those)
- [ ] Goal: the whole city loads fast and runs on a Raspberry Pi. Build one building type first, measure the load time and frame rate against the model, then roll out
- [ ] Our own rigging system for people and animals, built in code, so the pipeline needs no Meshy or Mixamo for characters
- [x] Side liveries pressed onto the body (first pass, farm vans and company cars)
- [ ] Vehicle stickers and liveries painted onto the car body itself (a marked area of the body takes the decal, the way a chroma key does), never floating beside it. Pass over every car in the catalogue
- [ ] Every car broken into parts (doors, lights, interior, seats). Each seat tagged with a sitting pose, and the driver's hands placed on the wheel, checked car by car

## Buildings you walk into

- [ ] No more circles on the ground or beaming into buildings (cars keep how they work today)
- [ ] Real shop interiors behind real open doorways: walk in, walk the aisles, ACTION at a shelf opens that aisle on the shop's site, walk out. No till needed
- [ ] Shops modelled after real kinds of store: a corner store (like a 7-Eleven), a big supermarket (like a ShopRite), a smart grocer (like a Woolworths), restaurants
- [ ] Physical doors on every building, open or closed. People not allowed in a private place are kept out at the door
- [ ] A church interior with pews in rows, an aisle, an altar and coloured windows (a first one is now drawn in code); later a Meshy set with a proper budget (3,000 to 5,000 credits)
- [ ] Bank interior, and every other kind of building looking like what it is inside

## Streaming and speed

- [ ] A full 360 degree ring round you is always built: wherever you turn or jump, it's already standing. Only the far distance is pictures
- [ ] Final speed pass: measure when you'll reach each spot and how long it takes to build, and slow you down only when needed (a first version now eases the car off)
- [ ] Mountain boulders and the maze that disappear depending on where you look: find the cause with a test drive
- [ ] Everything fades in instead of popping: trees, grass, mountains, rocks and buildings grow or fade in over a second, and the far pictures cross-fade into the real models (cars too)
- [ ] Traffic that drives whole routes: cars leave by driving off somewhere out of sight and new ones come in from far away, never turning round in view
- [ ] Keep: plants growing through the off-road trails (a nice quirk)
- [x] Minimap joins: roads drawn as one solid colour
- [ ] Roads: old road edges showing through new ones (double kerbs): needs the spot (a screenshot with the GPS reading)

## Co-op and racing

- [x] Co-op cars: everyone drives their own car (no passenger seats), so there's no shimmer between two copies of one car
- [x] Racing (first version: race flags on the map, gates along the roads, room races with shared results): start a race on the spot with friends, and race spots on the map to drive to for different kinds of race

## Farming and food (a full session)

- [ ] Lots of our own crops and foods, each drawn in code: enough variety that nobody needs to go elsewhere
- [ ] Every crop growable from seed and pickable in the fields

## The game on its own

- [ ] Position G.I.L.L. as the safe GTA alternative for kids: no swearing, no violence, a safe Roblox alternative too. Landing page and search pages written for parents
- [ ] The game as its own install, split out the way Retail was, then wrapped for Android first (Play Store), Apple after

## Lumu and the gang (its own game, later)

- [ ] Not part of G.I.L.L.: its own game in the same universe. Plot to decide (maybe Dr. Nyoga takes the kids, with a twist). The family solves it together, switching between characters and using each one's powers
