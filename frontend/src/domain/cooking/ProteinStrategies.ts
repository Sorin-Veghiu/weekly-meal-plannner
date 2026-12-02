import type { StepDraft } from "../Step";
import { batchesFor, L, lower, qL, RAW_MEAT_SAFETY, seasonWith, type CookingContext, type CookingMethodStrategy } from "./CookingMethodStrategy";

const batchNote = (n: number) => n > 1
  ? L(` Ai multă carne: gătește în ${n} tranșe, câte o tranșă pe rând, ca să nu se înghesuie.`, ` That's a lot of meat: cook it in ${n} batches, one after the other, so it isn't crowded.`)
  : L("", "");

export class StripPanFry implements CookingMethodStrategy {
  readonly method = "strip";
  steps(c: CookingContext): StepDraft[] {
    const n = lower(c.itemName), q = qL(c.quantity), s = seasonWith(c.seasoning), b = batchesFor(c.quantity);
    const bn = batchNote(b);
    return [
      { title: L(`Taie și condimentează ${n.ro}`, `Cut and season the ${n.en}`),
        text: L(`Usucă ${q.ro} ${n.ro} cu un prosop de hârtie (carnea udă nu se rumenește). Pe tocător, taie fâșii de grosime egală, cam cât degetul (1,5 cm)${s.ro}, pe toate părțile.`,
                `Pat ${q.en} ${n.en} dry with kitchen paper (wet meat won't brown). On the board, cut it into strips of even thickness, about finger-thick (1.5 cm)${s.en}, on all sides.`),
        tools: ["chopping_board", "knife"], safety: RAW_MEAT_SAFETY,
        why: L("Fâșiile egale se gătesc în același timp — nicio bucată crudă, nicio bucată uscată.", "Even strips cook in the same time — no raw pieces, no dry pieces.") },
      { title: L("Gătește carnea", "Cook the meat"),
        text: L(`Pune tigaia pe plită și încălzește 1 linguriță de ulei 2 minute. Pune fâșiile una lângă alta, să nu se atingă. Nu le mișca 2–3 minute, apoi întoarce-le cu clește sau furculița.${bn.ro}`,
                `Put the pan on the hob and heat 1 tsp oil for 2 minutes. Lay the strips side by side, not touching. Leave them alone for 2–3 minutes, then turn them with tongs or a fork.${bn.en}`),
        tools: ["frying_pan", "tongs"], heat: "medium-high", timer: (c.minutes + 1) * b,
        done: L("Taie cea mai groasă fâșie la mijloc: nu mai e deloc roz și sucul e limpede. Nu o lăsa mai mult — de acolo vine carnea uscată.", "Cut the thickest strip in half: no pink at all and the juice runs clear. Don't leave it longer — that's what makes it dry."),
        safety: L("Puiul și curcanul se mănâncă doar bine făcute.", "Chicken and turkey must always be cooked through.") },
      { title: L("Lasă carnea să se odihnească", "Let the meat rest"),
        text: L("Mută carnea pe o farfurie curată (nu pe cea pe care a stat crudă) și las-o să se odihnească 2 minute. Apoi taie fâșiile în bucăți mai mici dacă vrei.", "Move the meat to a clean plate (not the one it sat on raw) and let it rest 2 minutes. Then cut the strips smaller if you like."),
        tools: ["plate"], timer: 2 }
    ];
  }
}

export class SteakSear implements CookingMethodStrategy {
  readonly method = "steak";
  steps(c: CookingContext): StepDraft[] {
    const n = lower(c.itemName), q = qL(c.quantity);
    return [
      { title: L("Scoate carnea din frigider", "Take the meat out of the fridge"),
        text: L(`Scoate ${n.ro} (${q.ro}) din frigider cu 10 minute înainte. Usuc-o cu un prosop de hârtie și presară sare pe ambele părți.`, `Take the ${n.en} (${q.en}) out of the fridge 10 minutes before. Pat it dry with kitchen paper and salt both sides.`),
        timer: 10, safety: RAW_MEAT_SAFETY,
        why: L("Carnea rece în tigaie fierbinte se gătește neuniform.", "Cold meat in a hot pan cooks unevenly.") },
      { title: L("Rumenește carnea", "Sear the meat"),
        text: L("Încinge tigaia 3 minute cu 1 linguriță ulei, până când uleiul se mișcă repede ca apa. Pune carnea și nu o atinge 3–4 minute. Întoarce-o și încă 3–4 minute.", "Heat the pan for 3 minutes with 1 tsp oil, until the oil moves as fast as water. Add the meat and don't touch it for 3–4 minutes. Flip, another 3–4 minutes."),
        tools: ["frying_pan", "tongs"], heat: "high", timer: c.minutes * 2 + 1,
        done: L("Ambele părți au crustă maronie. Apasă cu degetul: dacă e fermă dar cedează puțin, e medie.", "Both sides have a brown crust. Press with a finger: firm with a little give means medium."),
        safety: L("Uleiul fierbinte poate sări — pune carnea în tigaie depărtând-o de tine.", "Hot oil can spit — lay the meat in the pan away from you.") },
      { title: L("Odihnă și feliere", "Rest and slice"),
        text: L("Pune carnea pe un tocător curat, las-o să se odihnească 5 minute, apoi taie felii subțiri, perpendicular pe fibrele cărnii (liniile care se văd pe ea).", "Put the meat on a clean board, let it rest 5 minutes, then slice thinly across the grain (the lines you can see running through it)."),
        tools: ["chopping_board", "knife"], timer: 5,
        why: L("Tăiată perpendicular pe fibre, carnea e mult mai fragedă.", "Cut across the grain, the meat is much more tender.") }
    ];
  }
}

export class MedallionPanFry implements CookingMethodStrategy {
  readonly method = "medallion";
  steps(c: CookingContext): StepDraft[] {
    const n = lower(c.itemName), q = qL(c.quantity), s = seasonWith(c.seasoning), bn = batchNote(batchesFor(c.quantity, 500));
    return [
      { title: L("Taie medalioanele", "Cut the medallions"),
        text: L(`Usucă ${q.ro} ${n.ro} cu un prosop de hârtie. Taie felii groase de 2 cm (medalioane)${s.ro}.`, `Pat ${q.en} ${n.en} dry with kitchen paper. Cut 2 cm thick slices (medallions)${s.en}.`),
        tools: ["chopping_board", "knife"], safety: RAW_MEAT_SAFETY },
      { title: L("Rumenește medalioanele", "Brown the medallions"),
        text: L(`Încinge 1 linguriță ulei 2 minute. Pune medalioanele, 3–4 minute pe fiecare parte, fără să le miști.${bn.ro}`, `Heat 1 tsp oil for 2 minutes. Add the medallions, 3–4 minutes per side, without moving them.${bn.en}`),
        tools: ["frying_pan", "tongs"], heat: "medium-high", timer: c.minutes * 2,
        done: L("Crustă aurie pe ambele părți; la mijloc e cel mult ușor roz pal și sucul e limpede.", "Golden crust on both sides; the centre is at most pale pink and the juices run clear.") },
      { title: L("Lasă la odihnit", "Let it rest"),
        text: L("Mută-le pe o farfurie curată și lasă-le 3 minute.", "Move to a clean plate and leave 3 minutes."), tools: ["plate"], timer: 3 }
    ];
  }
}

export class MinceBrown implements CookingMethodStrategy {
  readonly method = "mince";
  steps(c: CookingContext): StepDraft[] {
    const n = lower(c.itemName), q = qL(c.quantity), s = c.seasoning, bn = batchNote(batchesFor(c.quantity, 500));
    return [
      { title: L(`Rumenește ${n.ro}`, `Brown the ${n.en}`),
        text: L(`Încinge tigaia goală 2 minute (fără ulei — carnea are grăsimea ei). Pune ${q.ro} ${n.ro} și las-o 1 minut, apoi sfărâm-o cu spatula în bucăți mici. Amestecă la fiecare minut.${bn.ro}`,
                `Heat the empty pan for 2 minutes (no oil — the meat has its own fat). Add ${q.en} ${n.en} and leave it 1 minute, then break it up with the spatula into small crumbs. Stir every minute.${bn.en}`),
        tools: ["frying_pan", "spatula"], heat: "medium-high", timer: c.minutes + 1,
        done: L("Toată carnea e maronie, nicio bucată roz, și tigaia sfârâie, nu fierbe.", "All of it is brown, no pink bits, and the pan sizzles rather than bubbles."),
        safety: RAW_MEAT_SAFETY },
      { title: L("Condimentează", "Season"),
        text: L(`Ia tigaia de pe foc și condimentează cu ${s.ro}. Dacă pare uscată: 1 lingură de apă caldă, capac, 1 minut.`, `Take the pan off the heat and season with ${s.en}. If it looks dry: 1 tbsp hot water, lid on, 1 minute.`),
        tools: ["lid"],
        why: L("Condimentele puse la final nu se ard și nu devin amare.", "Spices added at the end don't burn or turn bitter.") }
    ];
  }
}

export class ChopPanFry implements CookingMethodStrategy {
  readonly method = "chop";
  steps(c: CookingContext): StepDraft[] {
    const n = lower(c.itemName), q = qL(c.quantity), s = c.seasoning, bn = batchNote(batchesFor(c.quantity, 450));
    return [
      { title: L("Pregătește carnea", "Prep the meat"),
        text: L(`Usucă ${n.ro} (${q.ro}) cu un prosop de hârtie. Dacă are margine de grăsime, fă 2–3 tăieturi mici în ea (nu se mai strânge în tigaie). Condimentează pe ambele părți cu ${s.ro}.`, `Pat the ${n.en} (${q.en}) dry with kitchen paper. If it has a fat edge, make 2–3 small cuts into it (stops it curling). Season both sides with ${s.en}.`),
        tools: ["knife"], safety: RAW_MEAT_SAFETY },
      { title: L("Gătește cotletele", "Cook the chops"),
        text: L(`Încinge 1 linguriță ulei 2 minute. Pune carnea și las-o ${c.minutes}–${c.minutes + 1} minute fără s-o miști, apoi întoarce-o și încă ${c.minutes}–${c.minutes + 1} minute.${bn.ro}`, `Heat 1 tsp oil for 2 minutes. Add the meat and leave it ${c.minutes}–${c.minutes + 1} minutes without moving, then flip and another ${c.minutes}–${c.minutes + 1} minutes.${bn.en}`),
        tools: ["frying_pan", "tongs"], heat: "medium-high", timer: (c.minutes + 1) * 2,
        done: L("Înțepi partea cea mai groasă: sucul iese limpede, nu roz.", "Poke the thickest part: the juices run clear, not pink.") },
      { title: L("Lasă la odihnit", "Let it rest"),
        text: L("Mută carnea pe o farfurie curată, 3 minute.", "Move the meat to a clean plate, 3 minutes."), tools: ["plate"], timer: 3 }
    ];
  }
}

export class ReadyMeatDice implements CookingMethodStrategy {
  readonly method = "readyDice";
  steps(c: CookingContext): StepDraft[] {
    const n = lower(c.itemName), q = qL(c.quantity);
    return [
      { title: L(`Încălzește ${n.ro}`, `Warm the ${n.en}`),
        text: L(`Taie ${q.ro} ${n.ro} cubulețe cam de 1 cm. Pune 1 linguriță ulei în tigaie și rumenește cubulețele 2 minute, amestecând.`, `Dice ${q.en} ${n.en} into roughly 1 cm cubes. Add 1 tsp oil to the pan and brown the cubes for 2 minutes, stirring.`),
        tools: ["chopping_board", "knife", "frying_pan", "spatula"], heat: "medium", timer: 2,
        done: L("Marginile sunt ușor aurii. E deja gătită — doar o încălzești.", "The edges are lightly golden. It's already cooked — you're only warming it.") }
    ];
  }
}
