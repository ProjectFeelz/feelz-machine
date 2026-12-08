# G.I.L.L. law and order: the map

Goal: show good and bad side by side, always steering toward good. Light-handed and kid-safe, never cruel.

## 1. What counts as an offence

| Offence | How the game sees it | Weight |
|---|---|---|
| Damaging someone's property | Hitting or breaking a placed piece, fence, stall, window or build that belongs to another player or the town | 1 |
| Damaging a car | Ramming a parked or owned car on purpose (a hard hit with no traffic reason) | 1 |
| Ruining crops | Trampling, digging up or driving over someone else's farm plot | 1 |
| Stealing | Taking a car with an owner, taking goods without paying, taking from someone's chest or yard | 2 |
| Hurting people | Punching or knocking down townsfolk who did nothing | 2 |
| Animals | Not possible at all. Animals can't be harmed anywhere in the game, so there's nothing to punish | - |

Accidents don't count: a bump in traffic, or knocking over a bin, is just life in the city.

## 2. Heat: the moment it happens

- Every offence adds **heat** (its weight). Heat cools on its own after about 2 minutes of good behaviour.
- **Heat 1:** a witness calls it in. A short note says "Someone saw that."
- **Heat 2 or more:** a cop car is sent. It drives the roads to you, siren on, using the same traffic system as other cars.

## 3. The chase and the arrest

1. The cop car finds you and follows. On foot, an officer gets out and runs after you.
2. If you stop, or the officer reaches you, you're **arrested**. No fighting, no injuries: handcuffs, then into the back seat.
3. The cop car drives you to the nearest **police station** (the safety stations already on the map).
4. **Time-out**: you sit in a holding room you can look around but can't leave. The timer is on screen.
5. Losing the cop for 60 seconds (out of sight, hidden, far away) ends the chase, but the offence stays on your record.

## 4. Record and time-outs

- Each arrest goes on your **record**, saved with your account.

| Arrests | Time-out |
|---|---|
| 1st | 30 seconds |
| 2nd | 1 minute |
| 3rd | 2 minutes |
| 4th | 5 minutes |
| 5th | 10 minutes |
| 6th | 1-day ban from the shared city (single player and role play still work) |

- **Good behaviour clears it:** every hour of play with no offences removes one arrest from the record. Helping people (jobs, deliveries, finding lost things) earns **good standing**, which removes arrests faster.
- Reputation shows as a simple badge: Good citizen, Known to police, Wanted.

## 5. Role-play mode (for friends in a room)

- The host turns on **Role play** in the room settings before playing. Everyone in the room sees a "Role play" badge.
- In role play:
  - Nothing counts toward anyone's record or reputation.
  - Any player can pick a side: Cop or Robber (or Citizen).
  - Cops get a cop car, a siren and handcuffs. Robbers get "jobs" (a pretend bank run or a getaway) with loot that's only points for the round.
  - An arrest sends the robber to the station's holding room for a short round time-out (20 seconds), then back in the game.
  - Score for the round: cops count arrests, robbers count escapes. Shown at the end.
- Role play ends when the host turns it off or the room closes. Anything taken or broken in role play is put back.

## 6. Kid-safe rules that never change

- No blood, no weapons beyond what the game already has, no harming animals.
- Arrests are calm: handcuffs, a ride, a time-out. No beatings, no shouting.
- Messages explain what happened and what to do instead ("That stall belonged to someone. Try a job at the market for money.").

## 7. Build order

1. Offence detection hooks (property, cars, crops, stealing, hurting people) feeding the heat score
2. Cop car dispatch and chase (built on traffic and the enforcer chase)
3. Arrest, ride and holding room at the station, with the on-screen timer
4. Saved record, escalating time-outs, cooling off, good standing and the badge
5. Role-play mode: room toggle, sides, round score and the reset
6. Day ban from the shared city (server side, Supabase)
