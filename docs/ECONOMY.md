# Workshop — Economy Specification

**Status:** Draft 1 (2026-12-13). Every number here is a **balancing assumption [BAL]** unless marked otherwise. Prices are *not* real-world market prices.
Related decisions: D6, D7, D23, D24.

---

## 1. Principles

1. **Mostly a puzzle game (D6).** Money is a gentle push towards jobs, upgrades and restoration, never a threat (except in the post-MVP hard mode).
2. **Realistic ratios, tuned pacing (D24).** Relative costs between items follow the real world; one **global pacing factor** scales everything for fun.
3. **Neutral currency.** Shown as a currency symbol not tied to any country (working name "¤"; see OPEN_QUESTIONS.md).
4. **Deterministic where it teaches, probabilistic where it adds life.** Job pay, material prices and time costs are deterministic. Listings, job arrivals and machine condition are seeded random.
5. **Never stuck.** Small paying work is always available; items can be sold.

## 2. Price index model

```
price(item) = base_index(item) × category_factor × pacing_factor × condition_factor (machines)
```
- **base_index** preserves real-world ratios within and between categories. The verification agent derives ratios from current supplier price lists (cited, dated) and records them in `content/economy/price-index.json`.
- **pacing_factor** (single global value) tunes overall affordability. Start: 1.0.
- **Ratios, not prices, are the truth.** If real steel prices double, the ratios stay roughly the same; only re-verification changes them.

### 2.1 Materials (index per kg; mild steel = 1.0) [VERIFY ratios]
| Material | Index / kg | Note |
|---|---|---|
| Mild steel 1018 | 1.0 | Baseline |
| 12L14 | 1.3 | |
| 4140 pre-hard | 2.0 | |
| 6061 aluminium | 3.0 | Cheaper per volume than its per-kg price suggests (density about 1/3) |
| 360 brass | 6.0 | |
| 932 bronze | 9.0 | Expensive: a mistake on the cross-slide nut hurts |
| 304 stainless | 4.0 | |
| Gray cast iron (bar) | 2.0 | |
Placeholder ratios, for orientation only. Offcuts sell back at 30–50% (scrap value is lower) [BAL].

### 2.2 Tools and consumables (relative)
| Item | Index |
|---|---|
| HSS tool blank (3/8 in) | 1 |
| Brazed carbide tool | 2 |
| Carbide insert (each) | 1.5 |
| Twist drill (10 mm HSS) | 1 |
| Acme tap for the cross-slide nut | 8 |
| Cutting oil (bottle) | 1 |

### 2.3 Instruments (relative)
| Item | Index |
|---|---|
| Dial calipers | 4 |
| 0–1 in micrometer | 6 |
| Dial test indicator + magnetic base | 7 |
| Telescoping gauge set | 3 |

### 2.4 Machines
```
machine_price = new_price_index × age_factor × condition_factor × market_noise
condition_factor ranges from ≈ 0.1 (seized, incomplete) to ≈ 0.6 (running, worn) to 1.0 (new)
```
| Machine | Seized | Running (worn) | New equivalent |
|---|---|---|---|
| 9 in lathe | 300 ¤ | 1,200 ¤ | 3,000 ¤ |
| Four-jaw chuck (used) | — | 120 ¤ | 300 ¤ |
| Knee mill (post-MVP) | 900 ¤ | 3,500 ¤ | 9,000 ¤ |
These are **[BAL] game prices** built from the ratios above, not market quotes.

## 3. Starting position

| Item | Value |
|---|---|
| Starting cash | 250 ¤ |
| First job pay (latch bracket) | 25 ¤ |
| Repeat order (5 brackets) | 100 ¤ |
| Seized lathe on classifieds | 300 ¤ |

After the first 20 minutes the player has about 375 ¤ before material costs, enough for the seized lathe with a little left, by design (D18).

## 4. Overheads

| Overhead | Amount | Charged |
|---|---|---|
| Rent | 40 ¤ | Weekly (every 5 shop days) |
| Power | 0.5 ¤ per machine-hour of spindle time | At end of day |
| Consumables | Per use (cutting oil, abrasives) | On use |
Overheads exist to make scrap and idle time felt, not to threaten (D6). Rent is about the value of two small jobs [BAL].

## 5. Job economics

### 5.1 Offered pay (customer jobs)
```
pay = (est_hours × shop_rate + material_cost × markup) × difficulty_factor × customer_factor
```
- **est_hours** from the job's reference process plan (authored for key jobs; computed for template jobs from feature counts and tolerances).
- **shop_rate:** 20 ¤ per shop hour [BAL].
- **difficulty_factor:** rises with tighter tolerances and finish requirements, reflecting the real cost of tolerance (see the binder entry on tolerance and cost).
- **customer_factor:** per-customer generosity and current relationship.

Because pay is fixed against a *reference* plan, a cleverer plan (fewer setups, a fixture, less scrap) earns more per hour. **This is where cleverness pays** (D7).

### 5.2 Delivery outcomes
| Outcome | Pay | Relationship |
|---|---|---|
| In spec, on time | 100% | + |
| In spec, priorities exceeded (e.g. finish for the restorer) | 100% + bonus 10–25% | ++ |
| Late (by days) | −10% per day, minimum 50% | − |
| Out of spec, usable (customer accepts) | 50–80% | − |
| Out of spec, rejected | 0% (rework allowed before deadline) | −− |

### 5.3 Always-available work (safety net)
- A rotating pool of **small template jobs** (simple spacers, pins, drilled plates) is always on offer, at low pay but never zero.
- The neighbour always has a small repair available.
- Items can be sold back at 40–70% of their value [BAL].

## 6. Reputation

- **Per customer:** relationship value from −100 to +100. It affects offer frequency, pay, patience with lateness, and key-job availability.
- **Capability record** (see PROGRESSION.md section 9): what you've shown you can do. Not a currency.

## 7. Time economics (D23)

- **Shop day:** 8 shop hours by default (the player can work late: up to 4 extra hours, with no penalty in the MVP) [BAL].
- **Job deadlines** are in days; typical slack is 1.5–3× the reference hours.
- **Tooling payback:** the tooling ledger shows hours saved × shop_rate as "value returned", so players can see a fixture paying for itself.

## 8. Balancing assumptions and targets

| Target | Value |
|---|---|
| Lathe affordable | ≈ 20–25 min of play |
| First restoration part pays for itself (via better pay on precision jobs) | Within ~1 h |
| Typical job uses | 20–60 min of real play |
| Share of income from template vs key jobs (MVP) | ≈ 50/50 |
| Cash never below one week's rent for an engaged player | Always true if they take available jobs |

Balancing is done by adjusting **pacing_factor**, **shop_rate**, and the pay formula's factors, not individual prices.

## 9. Post-MVP

- **Marketplace:** demand curves per product category, price elasticity, inventory holding cost, seasonal trends.
- **Quoting:** player-estimated quotes on larger jobs, priced against their own job-card history.
- **Hard mode:** loans, bankruptcy.
