import { Quantity } from "../Quantity";
import type { StepDraft } from "../Step";
import { L, lower, qL, type CookingContext, type CookingMethodStrategy } from "./CookingMethodStrategy";

const grams = (q: Quantity) => q.amount ?? 0;

export class OvenRoast implements CookingMethodStrategy {
  readonly method = "ovenRoast";
  steps(c: CookingContext): StepDraft[] {
    const n = lower(c.itemName), q = qL(c.quantity), trays = grams(c.quantity) > 600 ? 2 : 1;
    const trayNote = trays > 1 ? L(" Împarte pe 2 tăvi — pe una singură s-ar înghesui și s-ar înmuia.", " Split over 2 trays — on one they'd crowd and steam.") : L("", "");
    return [
      { title: L("Pornește cuptorul", "Switch on the oven"),
        text: L("Preîncălzește cuptorul la 200°C, cu ventilație dacă are (simbolul cu elice). Pune hârtie de copt pe tavă.", "Preheat the oven to 200°C, fan setting if it has one (the propeller symbol). Line the tray with baking paper."),
        tools: ["baking_tray", "baking_paper"], ovenC: 200,
        why: L("Cât tai legumele, cuptorul se încălzește — nu pierzi timp.", "The oven heats up while you chop — no time wasted.") },
      { title: L(`Taie ${n.ro}`, `Cut the ${n.en}`),
        text: L(`Curăță ${q.ro} ${n.ro} cu curățătorul. Taie felii de 2 cm, apoi fâșii, apoi cuburi de 2 cm (mai mici = gata mai repede). Într-un bol, amestecă-le cu 1 linguriță ulei, un praf de sare și ${c.herb.ro}. Întinde-le pe tavă într-un singur strat.${trayNote.ro}`,
                `Peel ${q.en} ${n.en} with the peeler. Cut 2 cm slices, then strips, then 2 cm cubes (smaller = faster). In a bowl toss them with 1 tsp oil, a pinch of salt and ${c.herb.en}. Spread on the tray in a single layer.${trayNote.en}`),
        tools: ["peeler", "chopping_board", "knife", "bowl"] },
      { title: L("Coace", "Roast"),
        text: L("Pune tava pe raftul din mijloc. După 12 minute scoate-o cu mănușile și întoarce cuburile cu spatula, apoi încă 10–13 minute. Între timp treci la pasul următor.", "Put the tray on the middle shelf. After 12 minutes take it out with oven gloves and turn the cubes with the spatula, then another 10–13 minutes. Move on to the next step meanwhile."),
        tools: ["oven_gloves", "spatula"], ovenC: 200, timer: c.minutes,
        done: L("Marginile sunt aurii și furculița intră fără efort.", "The edges are golden and a fork slides in without effort."),
        safety: L("Tava și aburul din cuptor ard — folosește mereu mănușile și deschide ușa ținând fața departe.", "The tray and oven steam burn — always use gloves and open the door with your face away.") }
    ];
  }
}

export class AbsorptionRice implements CookingMethodStrategy {
  readonly method = "absorption";
  steps(c: CookingContext): StepDraft[] {
    const q = qL(c.quantity), water = Quantity.of(Quantity.round(grams(c.quantity) * 2, "ml"), "ml"), w = qL(water);
    return [
      { title: L("Clătește orezul", "Rinse the rice"),
        text: L(`Pune ${q.ro} orez (crud) în sită și clătește-l sub apă rece, amestecând cu mâna, până apa iese aproape limpede (~1 minut).`, `Put ${q.en} rice (uncooked) in a sieve and rinse under cold water, stirring with your hand, until the water runs almost clear (~1 minute).`),
        tools: ["sieve", "scale"] },
      { title: L("Fierbe orezul", "Cook the rice"),
        text: L(`Pune orezul în oala mică cu ${w.ro} apă rece și un praf de sare. Dă în clocot fără capac, apoi dă focul la minimum, pune capacul și lasă 12 minute. Nu ridica capacul!`, `Put the rice in the small pot with ${w.en} cold water and a pinch of salt. Bring to the boil without the lid, then turn the heat to the lowest setting, put the lid on and leave 12 minutes. Don't lift the lid!`),
        tools: ["saucepan", "lid"], heat: "low", timer: 12,
        why: L("Aburul prins sub capac termină de gătit orezul. Dacă ridici capacul, scapă.", "The steam trapped under the lid finishes the rice. Lift the lid and it escapes.") },
      { title: L("Odihnă", "Rest"),
        text: L("Ia oala de pe plită și las-o acoperită 5 minute. Apoi afânează orezul cu o furculiță.", "Take the pot off the hob and leave it covered 5 minutes. Then fluff the rice with a fork."),
        tools: ["fork"], timer: 5,
        done: L("Nu mai e apă pe fund și boabele sunt moi.", "No water left at the bottom and the grains are tender.") }
    ];
  }
}

export class BoilPotatoes implements CookingMethodStrategy {
  readonly method = "boil";
  steps(c: CookingContext): StepDraft[] {
    const n = lower(c.itemName), q = qL(c.quantity);
    return [
      { title: L(`Curăță și taie ${n.ro}`, `Peel and cut the ${n.en}`),
        text: L(`Curăță ${q.ro} ${n.ro}, apoi taie cuburi de 2 cm. Pune-le în oala mare, acoperă-le cu apă rece cu 2 cm deasupra și adaugă 1 linguriță sare.`, `Peel ${q.en} ${n.en}, then cut into 2 cm cubes. Put them in the large pot, cover with cold water 2 cm above them and add 1 tsp salt.`),
        tools: ["peeler", "chopping_board", "knife", "large_pot"],
        why: L("Pornind din apă rece, se fierb uniform, nu doar pe exterior.", "Starting in cold water cooks them evenly, not just on the outside.") },
      { title: L("Fierbe", "Boil"),
        text: L("Dă în clocot cu capacul pus, apoi ia capacul și dă focul la mediu, să fiarbă încet.", "Bring to the boil with the lid on, then remove the lid and turn to medium so it simmers."),
        tools: ["lid"], heat: "medium", timer: c.minutes,
        done: L("Înțepi un cub cu furculița: intră și iese fără efort.", "Poke a cube with a fork: it goes in and slides off easily.") },
      { title: L("Scurge", "Drain"),
        text: L("Pune sita în chiuvetă și toarnă cartofii cu apă cu tot, dinspre tine. Lasă-i 1 minut să se zvânte.", "Put the sieve in the sink and pour the potatoes in, away from you. Leave them 1 minute to steam dry."),
        tools: ["sieve"],
        safety: L("Aburul care se ridică din chiuvetă arde — ține fața deoparte.", "The steam rising from the sink burns — keep your face back.") }
    ];
  }
}

export class ToastBread implements CookingMethodStrategy {
  readonly method = "toast";
  steps(c: CookingContext): StepDraft[] {
    const n = lower(c.itemName), q = qL(c.quantity);
    return [
      { title: L("Prăjește pâinea", "Toast the bread"),
        text: L(`Prăjește ${q.ro} de ${n.ro} în prăjitor (treapta medie) sau într-o tigaie uscată, 1–2 minute pe fiecare parte.`, `Toast ${q.en} of ${n.en} in the toaster (middle setting) or a dry pan, 1–2 minutes per side.`),
        tools: ["toaster"], timer: c.minutes,
        done: L("Aurie și crocantă la margini.", "Golden and crisp at the edges.") }
    ];
  }
}

export class CouscousSoak implements CookingMethodStrategy {
  readonly method = "couscous";
  steps(c: CookingContext): StepDraft[] {
    const q = qL(c.quantity), water = qL(Quantity.of(Quantity.round(grams(c.quantity) * 1.5, "ml"), "ml"));
    return [
      { title: L("Hidratează cușcușul", "Soak the couscous"),
        text: L(`Fierbe ${water.ro} apă (în fierbător sau oală). Pune ${q.ro} cușcuș într-un bol, adaugă un praf de sare și 1 linguriță ulei, toarnă apa clocotită peste și acoperă cu o farfurie.`, `Boil ${water.en} water (kettle or pot). Put ${q.en} couscous in a bowl with a pinch of salt and 1 tsp oil, pour the boiling water over and cover with a plate.`),
        tools: ["bowl", "plate"], timer: 5 },
      { title: L("Afânează", "Fluff"),
        text: L("Ia farfuria și afânează cușcușul cu furculița.", "Remove the plate and fluff the couscous with a fork."),
        tools: ["fork"], done: L("Boabele sunt separate și moi.", "The grains are separate and soft.") }
    ];
  }
}
