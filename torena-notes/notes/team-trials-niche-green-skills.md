# Team Trials Scoring: Competitive Spirit, Lone Wolf, Sympathy and Maverick
 
**Author:** Da_W1nn3r

**Published:** 11/26/2026

**Updated:** 11/28/2026
 
**Sources:** the game's `master.mdb` (`skill_data`, `skill_set` 200001–200032); NPC pool structure verified in-game.
 
**Assumptions:**
- We use base values with no scaling to the points, such as wins or support card bonuses.
- We do not factor in the skills' effectiveness at winning Team Trials races.
- We assume the 8 NPC Umamusume templates are drawn from the pool without replacement and with an equal chance of any template being picked. This matches the observed behaviour of the game as of the time of update.

## TLDR
Sympathy is only good with 3 copies. This is the same regardless of distance. The EV is 0 pts for 1 copy, increases to 357 pts for 2 and 1339 pts for 3 copies assuming opponents are not bringing Sympathy. If opponents bring Sympathy your EV can increase up to 1500 pts. Lone Wolf works only on Sprint, Mile and Dirt races due to them not having NPCs to disrupt triggering the skill, also assuming opponent doesn't bring Lone Wolf. Both Competitive Spirit ○ and Maverick ○ require heavy setup to proc and forgo either better skills or sources of Team Trial pts to take and get working. 

## Skill Mechanics
 
| Skill | ID | Condition | Base SP Cost |
| :--- | :--- | :--- | :--- |
| Competitive Spirit ○ | 200282 | `running_style_count_same_rate>=40` | 90 |
| Competitive Spirit ◎ | 200281 | `running_style_count_same_rate>=40` | 110 (200 total) |
| Lone Wolf | 201641 | `same_skill_horse_count==1` | 70 |
| Sympathy | 201631 | `same_skill_horse_count>=5` | 70 |
| Maverick ○ | 201631 | `same_skill_horse_count<=0` | 90 |
| Maverick ◎ | 201631 | `same_skill_horse_count<=0` | 110 (200 total) |
 
Note the asymmetry: Lone Wolf is a *denial* skill (any second holder kills it for **everyone**), and Sympathy is a *coop* skill (any holder, including the opponent's, helps **everyone**). Competitive Spirit and Maverick depend on the running-style census.
 
## What the Field Looks Like
 
### NPC Pools (6 NPCs drawn from a race-type pool of 8 builds)
 
| Race Type | Pool | Sympathy Builds | Lone Wolf Builds |
| :--- | :--- | :--- | :--- |
| Sprint | Group 1 (200001–200008) | 3/8 | **0/8** |
| Mile / Dirt | Group 2 (200009–200016) | 3/8 | **0/8** |
| Medium | Group 3 (200017–200024) | 3/8 | **3/8** |
| Long | Group 4 (200025–200032) | 3/8 | **2/8** |
 
The NPC style pool has exactly 2 builds per style (Front/Pace/Late/End) in each pool of 8. The draw is modelled as 6 distinct builds chosen uniformly from the 8.
 
The full pool can be found [here](https://da-w1nn3r.github.io/UmaTools/master-browser/index.html#/tt-builds) after inserting your `master.mdb` file.
 
### Player Meta
 
- We expect both player teams to spread their 3 Umas across **different running styles** to maximise Good Positioning points. These are granted to the front-most runner of each style during the mid-race and the transition to the late-race, so there are at most 1–2 of any given style per player team.
- From current observations, **almost no players currently run these skills**, so the opponent's contribution is ≈ 0 in the baseline case.
## Skill Analysis
 
### Lone Wolf
 
Lone Wolf only triggers if the skill holder is the only one with Lone Wolf. Like many other green skills, it is guaranteed to trigger when its condition is met.
 
#### Independent of the Opponent
 
| Race Type | P(no NPC has Lone Wolf) = Activation |
| :--- | :--- |
| Sprint, Mile, Dirt | **100%** |
| Medium | **0%** |
| Long | **3.6%** |
 
#### Considering the Opponent
 
- The only remaining failure mode in Sprint/Mile/Dirt is the opponent mirroring Lone Wolf. At current low adoption this is negligible, so **Lone Wolf is effectively a guaranteed +40 Speed green and 500 pts for 70 SP in Sprint, Mile and Dirt.**
- If a second player holder appears, the skill fails to activate for *both*. It is a mutual-denial trap in a mirror matchup, but NPCs cannot deny you in these races.
- In **Medium/Long it is worthless regardless of the opponent**: NPCs alone kill it 100% / 96.4% of the time because of the pool of skill templates they draw from. In Medium it can *never* activate.
**Verdict:** A strong, cheap, near-unconditional green in Sprint/Mile/Dirt, and a very poor skill in Medium/Long (literally 0% in Medium). Its risk scales with the number of other players running it. In Sprint/Mile/Dirt, bringing Lone Wolf is an easy way to score points, but be aware that as the meta changes it can become less reliable.
 
### Sympathy
 
Sympathy triggers when there are ≥5 holders of the skill. Like many other green skills, it is guaranteed to trigger when the condition is met.
 
#### NPC Sympathy
 
The NPC maximum is 3 in every pool, so **NPCs alone can never activate it**; player copies are mandatory. Because only 5 templates in each pool lack Sympathy, a 6-draw **will always include at least one** Sympathy NPC.
 
NPC Sympathy count distribution (6 drawn from a pool of 8, identical for every race type):
 
| NPC Holders | 0 | 1 | 2 | 3 |
| :--- | :--- | :--- | :--- | :--- |
| All race types (3 in pool) | **0%** | 10.7% | 53.6% | 35.7% |
 
#### Independent of the Opponent
 
| Your Copies | Activation Chance (all race types) |
| :--- | :--- |
| 1 | **0%** |
| 2 | 35.7% |
| 3 | **89.3%** |
 
#### Considering the Opponent
 
- Sympathy has a **positive cross-team externality**: opponent copies count toward your threshold too. If the opponent also commits 3 copies, 3 + 3 = 6 ≥ 5, giving **100% activation in every race, independent of NPCs**.
- Even **one** opponent copy completes a full-team commit: your 3 + their 1 = 4, and the draw guarantees ≥1 Sympathy NPC, giving **100% activation**.
- Mixed adoption helps too: your 2 + opponent 1 already reaches the same 89.3% as a full solo commit, and so does your 1 + opponent 2.
- There is no denial scenario. More adopters strictly improves everyone's activation, the opposite of Lone Wolf.
**Verdict:** A 70 SP skill that grants +40 Speed and procs in ~89% of races with proper setup, equally in every race type. It becomes guaranteed if the opponent runs even a single copy. One lone copy, however, is essentially useless (0%).
 
### Competitive Spirit
 
Like Sympathy, Competitive Spirit requires ≥5 runners, but they must share your running style rather than hold the skill. Like many other green skills, it is guaranteed to proc if the condition is met.
 
#### NPC Styles
 
The NPC pool has exactly 2 of each style, giving the following probabilities:
 
| NPC Count of Your Style | 0 | 1 | 2 |
| :--- | :--- | :--- | :--- |
| Probability | 3.6% | 42.9% | 53.6% |
 
NPCs contribute on average only **1.5** runners of your style and can never contribute more than 2.
 
#### Activation Probability by Team Composition
 
The opponent is modelled as style-diverse (3 distinct styles, so a 75% chance one matches yours):
 
| Your Team's Copies of the Style | Independent of Opponent (need 5 from your 3 + 6 NPCs) | With Style-Diverse Opponent |
| :--- | :--- | :--- |
| 1 (fully diverse team, the meta) | **0%** | **0%** (needs ≥3 NPC matches; max 2) |
| 2 (partial stack) | 0% | 40.2% |
| 3 (full stack) | 53.6% | 85.7% |
 
**Verdict:** Competitive Spirit is essentially useless under the current point scoring. To optimise for triggering it, you would need to stack your team on a single style. This forgoes one of the key sources of points, *Good Positioning*, worth a potential 2,000 pts per style. Without stacking, Competitive Spirit never procs. With stacking, you lose 4,000 potential pts, which harms your ability to high-roll and likely your overall score.
 
### Maverick
 
Maverick procs if no other runners share the holder's running style. Like the other green skills discussed here, it is guaranteed when the condition is met. Maverick also provides +20 extra Speed compared with the other speed greens, at +60 and +80.
 
#### NPC Styles
 
The NPC pool has exactly 2 of each style, giving the following probabilities:
 
| NPC Count of Your Style | 0 | 1 | 2 |
| :--- | :--- | :--- | :--- |
| Probability | 3.6% | 42.9% | 53.6% |
 
NPCs are relatively evenly distributed across styles, making a style with no NPCs unlikely.
 
#### Activation Probability by Team Composition
 
The opponent is modelled as style-diverse (3 distinct styles, so one style is not picked):
 
| Your Team's Copies of Maverick | Independent of Opponent (need 0 matches among your 3 + 6 NPCs) | With Style-Diverse Opponent |
| :--- | :--- | :--- |
| 1 | **3.6%** | **0.9%** |
| 2 | 7.1% | 1.8% |
| 3 | 10.7% | 2.7% |
 
**Verdict:** Like Competitive Spirit, Maverick is essentially useless and a waste of SP. The NPC pool and your opponent's styles make the expected value so low that Maverick has no value as a Team Trials skill. Almost all other skills will be more productive.
 
## Summary
 
| Skill | Sprint | Mile / Dirt | Medium | Long | Opponent Interaction |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Lone Wolf ×1 | ~100% | ~100% | **0%** | 3.6% | Mutual denial |
| Sympathy ×3 team | 89.3% | 89.3% | 89.3% | 89.3% | Mutual benefit |
| Competitive Spirit (diverse team) | **0%** | **0%** | **0%** | **0%** | Opponent cannot meaningfully assist |
| Maverick ×3 (diverse team) | **2.7%** | **2.7%** | **2.7%** | **2.7%** | Opponent style diversity reduces activation |
 
- **Lone Wolf:** Best-in-slot cheap green for Sprint/Mile/Dirt at current low adoption; avoid in Medium/Long entirely. Watch the meta: popularity is its only counter in Sprint/Mile/Dirt.
- **Sympathy:** Viable as a full-team commit, with a uniform ~89% in every race type that improves as more players adopt it. Never run a single copy.
- **Competitive Spirit:** Structurally incompatible with Team Trials' style-diversity incentives; skip it. A diverse team cannot reach the required five runners of one style, even with the opponent's three distinct styles.
- **Maverick:** Suffers from the opposite problem to Competitive Spirit. Although it only requires that no other runner shares your style, the NPC pool and opposing team make this surprisingly unlikely. Even with three Maverick Umas, activation is only ~2.7% for one instance to activate, costing 270 SP in total if put on each style.
## Expected Points (500 pt per activation, 3 Umas, activation-only objective)
 
**Objective:** Maximise expected score from skill activations, ignoring stat value.
 
EV per Uma = 500 × P(activation); team EV = the sum over the 3 Umas. All probabilities below use the current meta (opponent ≈ 0 skill adoption) while accounting for the opponent's three distinct running styles.
 
Maverick is an exception to the opponent skill-adoption assumption: its activation depends on the opponent's running styles regardless of whether they run Maverick.
 
### Per-Configuration EV Table (team total, pts per race)
 
| Configuration | Sprint / Mile / Dirt | Medium | Long |
| :--- | :--- | :--- | :--- |
| Lone Wolf ×1 | **500.0** | **0.0** | 17.9 |
| Lone Wolf ×2 or ×3 | **0** (self-denial: count ≥ 2 kills it for all holders) | 0 | 0 |
| Sympathy ×1 | 0.0 | 0.0 | 0.0 |
| Sympathy ×2 | 357.1 | 357.1 | 357.1 |
| Sympathy ×3 | **1339.3** | **1339.3** | **1339.3** |
| Competitive Spirit ×1 (diverse team) | 0.0 | 0.0 | 0.0 |
| Competitive Spirit ×3, diverse styles | 0.0 | 0.0 | 0.0 |
| Competitive Spirit ×3, stacked style | 803.6 (1285.7 with opponent style match) | 803.6 (1285.7) | 803.6 (1285.7) |
| Maverick ×1 (diverse team) | 4.5 | 4.5 | 4.5 |
| Maverick ×2 (diverse team) | 8.9 | 8.9 | 8.9 |
| Maverick ×3 (diverse team) | 13.4 | 13.4 | 13.4 |
| **Sympathy ×3 + Lone Wolf ×1** | **1839.3** | **1339.3** | **1357.1** |
| **Sympathy ×3 + Lone Wolf ×1 + Maverick ×3** | **1852.7** | **1352.7** | **1370.5** |
 
### Why These Are the Optimal Picks
 
1. **Lone Wolf: exactly one copy.** A second copy on your own team sets `same_skill_horse_count = 2` and scores 0 for both. One copy in Sprint/Mile/Dirt is a near-constant **+500 pts every race**, the single most reliable activation of these skills. In Medium its EV is exactly 0 and in Long only 17.9, so don't bother.
2. **Sympathy is superlinear: always run 3 or 0.** The third copy doesn't just add its own 500 × P; it raises P for the other two copies as well. The marginal value of the 3rd copy is **982 pts** (357.1 → 1339.3, in every race type). A single copy is worth 0 pts, so never run 1; 2 is weak value too.
3. **The two skills stack.** They census different things (skill counts are independent), so one Uma can carry both Sympathy and Lone Wolf and double-dip 1000 pts when both fire. Best per-race loadout:
   - Sprint / Mile / Dirt: **Sympathy ×3 + Lone Wolf ×1 → EV 1839 pts** (max possible 2000)
   - Medium: **Sympathy ×3 → EV 1339 pts** (Lone Wolf can never fire, so leave it off)
   - Long: **Sympathy ×3 (+ Lone Wolf ×1) → EV 1357 pts**
   - Full 5-race TT round (Sprint, Mile, Medium, Long, Dirt): **≈ 8214 expected pts** from these skills alone.
4. **Competitive Spirit doesn't work.** Its best case, with all 3 Umas stacked in one style with CS, yields 804 pts (1286 crediting the opponent's style match). That is still below Sympathy ×3's 1339, *and* it forfeits the Good Positioning scoring that motivates spreading styles in the first place. Under the diverse-team meta it is worth exactly 0 pts, so skip it entirely.
5. **Maverick has negligible expected scoring value.** With both teams running three distinct styles, exactly one of the four styles is absent from the opponent's team. For each Maverick Uma, there is a 1/4 chance that its style is the missing one. The NPC pool independently has a 1/28 chance of containing no NPCs of that style.
   Each Maverick Uma therefore has a 1/112 (0.89%) activation probability. Since our three Umas have distinct styles, these chances are mutually exclusive: only the Uma whose style is missing from the opponent can activate.
   - Maverick ×1: **4.5 expected pts**
   - Maverick ×2: **8.9 expected pts**
   - Maverick ×3: **13.4 expected pts**
   Even running Maverick on all three Umas adds only 13.4 expected points per race, which is extremely poor compared with the other greens discussed here. The SP-to-points ratio is worse still, as 3 copies of Maverick cost 270 SP across your 3 Team Trials runners for an average of 13.4 pts.
### Consistency vs. Expectation
 
Sympathy is all-or-nothing per race (all 3 copies fire together): it pays 1500 pts in ~89% of races and 0 in ~11%, identically in every race type. Lone Wolf is the opposite: a steady 500 in Sprint/Mile/Dirt and nothing in Medium.
 
Maverick is also highly inconsistent, but in the opposite direction to Sympathy: even with three copies, there is only a 2.7% chance of activation. Its expected scoring contribution is consequently very small.
 
### Meta Dynamics (Opponent Adoption)
 
- **Sympathy is coordination-positive:** Opponent copies count toward your 5. If the opponent runs just 1, your EV is a **guaranteed 1500 pts** (your 3 + their 1 = 4, and the draw guarantees ≥1 Sympathy NPC). Adoption can only help you.
- **Lone Wolf is anti-coordination:** If the opponent mirrors it, both score 0. EV = 500 × (1 − P(opponent runs Lone Wolf)). At today's near-zero adoption it's free points; if the meta catches on, expect this 500 pts to erode as more people carry it.
- **Competitive Spirit gains nothing from opponent style matches** under the diverse-team meta, as the census still can't reach 5 under normal circumstances.
- **Maverick is negatively affected by style diversity:** Unlike Sympathy and Lone Wolf, opponent skill adoption is irrelevant. What matters is whether the opponent runs the same style. With both teams running three distinct styles, only one of our three styles can be absent from the opponent team. This caps Maverick's activation opportunity at one Uma per race, even if all three carry it.
## Caveats
 
1. The 6 NPCs are modelled as distinct uniform draws from the 8-build pool; server-side generation is not in the master DB. This may change when new updates are introduced.
2. "Opponent ≈ 0 adoption" reflects the meta per user observation at the time of update. Lone Wolf and Sympathy probabilities move in opposite directions as adoption grows.
3. Maverick calculations assume both player teams use three distinct running styles, with the opponent therefore missing exactly one of the four styles. If the opponent starts stacking styles, Maverick activation probabilities will change.
4. Expected points measure skill activation scoring only (500 pts per activation). They do not account for the actual racing benefit of the skill's Speed bonus. This is particularly relevant to Maverick, which provides +20 additional Speed compared with other speed greens.
5. Maverick activation requires both the absence of NPCs of the Uma's style and the absence of opposing runners of that style. The two conditions are treated as independent because NPC selection and player team composition are separate. Opponent style is also modelled as uniform, but this is likely not the case in practice. Top players can judge other teams of similar ranks and have slightly higher chances with certain styles, but not significantly.
