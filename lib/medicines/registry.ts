/**
 * Parchi medicine registry — curated, source-attributed, offline.
 *
 * PURPOSE: help the doctor verify the IDENTITY of a dictated product (ingredient, strength, form).
 * It carries NO dosing, indication, contraindication, interaction or allergy data, and it does
 * NOT claim to cover the Indian market. Anything not listed here stays "unverified as spoken".
 *
 * Sources (all accessed 2026-12-12):
 *  - Indian generic products: PMBI Jan Aushadhi "Product & MRP List" (official Government of India
 *    catalogue), read from the public website https://janaushadhi.gov.in/product-portfolio/product-mrp-list.
 *    Each product keeps its Jan Aushadhi Drug Code and the exact product name as listed.
 *  - Ingredient identity: U.S. NLM RxNorm (RxNav REST API), ingredient concepts (TTY = IN) only.
 *    RxNorm is US-centric; it is used ONLY to anchor ingredient identity, never for Indian products/brands.
 *  - Brand → ingredient mappings: ONLY where the brand owner's / manufacturer's own document (or a
 *    regulator dossier for that product) states the composition. Retailer listings were NOT accepted.
 *    Brands seen only on retailer sites (e.g. Azithral, Glycomet, Pantocid, Stamlo, Amlong, Mox, Clavam)
 *    are deliberately NOT mapped.
 */

export type Unit = "mg" | "mcg" | "g";
export type DosageForm = "tablet" | "capsule" | "sachet";

export interface Ingredient {
  id: string;
  name: string; // Indian (IP) name used in display
  synonyms: string[]; // other official names (e.g. INN / USAN) — exact-match aliases
  /** Controlled spoken / transcription variants (curated). A match on these ALWAYS needs doctor confirmation. */
  spokenVariants: string[];
  rxnorm: { rxcui: string; name: string } | null;
}

export interface SourceRef {
  kind: "jan_aushadhi" | "manufacturer_document" | "regulator_document" | "rxnorm";
  publisher: string;
  identifier: string; // drug code / document title
  url: string;
  accessed: string;
}

export interface Product {
  id: string;
  /** Exact product name as listed by the source. */
  listedName: string;
  strengths: { ingredientId: string; value: number; unit: Unit }[];
  form: DosageForm;
  /** Release characteristic when the source states it (e.g. gastro-resistant). */
  release?: "gastro-resistant";
  packSize?: string;
  source: SourceRef;
}

export interface Brand {
  id: string;
  /** Brand name exactly as it appears in the manufacturer document (e.g. "Dolo 650"). */
  name: string;
  /** Spoken forms of this exact product name (case/space-insensitive). */
  terms: string[];
  /** Brand family this product belongs to (e.g. "crocin"). A bare family name is AMBIGUOUS when the family has >1 composition. */
  family: string;
  medicineId: string;
  strengths: { ingredientId: string; value: number; unit: Unit }[] | null;
  form: DosageForm | null;
  source: SourceRef;
}

export interface Medicine {
  id: string; // stable id; also the draft's `catalogId`
  name: string; // canonical generic name
  ingredientIds: string[];
  products: Product[];
}

const ACCESSED = "2026-12-12";
const JA_URL = "https://janaushadhi.gov.in/product-portfolio/product-mrp-list";
const ja = (code: string, listedName: string): SourceRef => ({ kind: "jan_aushadhi", publisher: "PMBI — Pradhan Mantri Bhartiya Janaushadhi Pariyojana", identifier: `Drug Code ${code}`, url: JA_URL, accessed: ACCESSED });

const rx = (rxcui: string, name: string) => ({ rxcui, name });

export const INGREDIENTS: Ingredient[] = [
  { id: "paracetamol", name: "Paracetamol", synonyms: ["acetaminophen"], spokenVariants: ["paracitamol", "parasitamol", "paracetmol", "paracetamole", "pcm", "पैरासिटामोल", "पेरासिटामोल"], rxnorm: rx("161", "acetaminophen") },
  { id: "ibuprofen", name: "Ibuprofen", synonyms: [], spokenVariants: ["ibuprofin", "ibrufen", "ibuprophen", "आइबुप्रोफेन"], rxnorm: rx("5640", "ibuprofen") },
  { id: "aceclofenac", name: "Aceclofenac", synonyms: [], spokenVariants: ["aceclofenak", "acyclofenac", "एसिक्लोफेनाक"], rxnorm: rx("16689", "aceclofenac") },
  { id: "diclofenac", name: "Diclofenac", synonyms: [], spokenVariants: ["diclofenak", "dicolfenac", "डाइक्लोफेनाक"], rxnorm: rx("3355", "diclofenac") },
  { id: "azithromycin", name: "Azithromycin", synonyms: [], spokenVariants: ["azithromycine", "azithro", "azitromycin", "एज़िथ्रोमाइसिन", "एजिथ्रोमाइसिन"], rxnorm: rx("18631", "azithromycin") },
  { id: "amoxicillin", name: "Amoxicillin", synonyms: ["amoxycillin"], spokenVariants: ["amoxcillin", "amoxicilin", "एमोक्सिसिलिन"], rxnorm: rx("723", "amoxicillin") },
  { id: "clavulanic-acid", name: "Clavulanic acid", synonyms: ["clavulanate", "potassium clavulanate"], spokenVariants: ["clavulanic"], rxnorm: rx("48203", "clavulanate") },
  { id: "cefixime", name: "Cefixime", synonyms: [], spokenVariants: ["cefixim", "sefixime", "सेफिक्सिम"], rxnorm: rx("25033", "cefixime") },
  { id: "ciprofloxacin", name: "Ciprofloxacin", synonyms: [], spokenVariants: ["cipro", "ciprofloxacine", "सिप्रोफ्लॉक्सासिन"], rxnorm: rx("2551", "ciprofloxacin") },
  { id: "metronidazole", name: "Metronidazole", synonyms: [], spokenVariants: ["metronidazol", "metronidazone", "मेट्रोनिडाजोल"], rxnorm: rx("6922", "metronidazole") },
  { id: "cetirizine", name: "Cetirizine", synonyms: [], spokenVariants: ["cetrizine", "cetrizin", "citrizine", "सेट्रिज़िन", "सेटिरिज़िन"], rxnorm: rx("20610", "cetirizine") },
  { id: "levocetirizine", name: "Levocetirizine", synonyms: [], spokenVariants: ["levocetrizine", "levocetrizin", "लेवोसेट्रिज़िन"], rxnorm: rx("356887", "levocetirizine") },
  { id: "montelukast", name: "Montelukast", synonyms: [], spokenVariants: ["montelucast", "montelukas", "मोंटेलुकास्ट"], rxnorm: rx("88249", "montelukast") },
  { id: "pantoprazole", name: "Pantoprazole", synonyms: [], spokenVariants: ["pantoprazol", "pantaprazole", "पैंटोप्राज़ोल", "पैन्टोप्राजोल"], rxnorm: rx("40790", "pantoprazole") },
  { id: "omeprazole", name: "Omeprazole", synonyms: [], spokenVariants: ["omeprazol", "omiprazole", "ओमेप्राज़ोल"], rxnorm: rx("7646", "omeprazole") },
  { id: "domperidone", name: "Domperidone", synonyms: [], spokenVariants: ["domperidon", "domperidome", "डोम्पेरिडोन"], rxnorm: rx("3626", "domperidone") },
  { id: "ondansetron", name: "Ondansetron", synonyms: [], spokenVariants: ["ondensetron", "ondansetrone", "ओन्डेनसेट्रोन"], rxnorm: rx("26225", "ondansetron") },
  { id: "dicyclomine", name: "Dicyclomine", synonyms: ["dicycloverine"], spokenVariants: ["dicyclomin", "dicylomine", "डाइसाइक्लोमिन"], rxnorm: rx("3361", "dicyclomine") },
  { id: "metformin", name: "Metformin", synonyms: ["metformin hydrochloride"], spokenVariants: ["metformine", "metphormin", "मेटफॉर्मिन"], rxnorm: rx("6809", "metformin") },
  { id: "glimepiride", name: "Glimepiride", synonyms: [], spokenVariants: ["glimiperide", "glimepride", "ग्लिमेपिराइड"], rxnorm: rx("25789", "glimepiride") },
  { id: "amlodipine", name: "Amlodipine", synonyms: [], spokenVariants: ["amlodepine", "amlodipin", "एम्लोडिपिन"], rxnorm: rx("17767", "amlodipine") },
  { id: "telmisartan", name: "Telmisartan", synonyms: [], spokenVariants: ["telmisarten", "telmisartaan", "टेल्मिसर्टन"], rxnorm: rx("73494", "telmisartan") },
  { id: "losartan", name: "Losartan", synonyms: ["losartan potassium"], spokenVariants: ["losartaan", "lozartan", "लोसार्टन"], rxnorm: rx("52175", "losartan") },
  { id: "atorvastatin", name: "Atorvastatin", synonyms: [], spokenVariants: ["atorvastatine", "atorvastin", "एटोरवास्टेटिन"], rxnorm: rx("83367", "atorvastatin") },
  { id: "caffeine", name: "Caffeine", synonyms: [], spokenVariants: [], rxnorm: rx("1886", "caffeine") },
  { id: "tramadol", name: "Tramadol", synonyms: [], spokenVariants: [], rxnorm: rx("10689", "tramadol") },
  { id: "ors", name: "Oral rehydration salts", synonyms: ["ors", "oral rehydration salt"], spokenVariants: ["o r s"], rxnorm: null },
];

const s = (ingredientId: string, value: number, unit: Unit = "mg") => ({ ingredientId, value, unit });
const p = (code: string, listedName: string, strengths: Product["strengths"], form: DosageForm, packSize: string, release?: Product["release"]): Product =>
  ({ id: `ja-${code}`, listedName, strengths, form, packSize, ...(release && { release }), source: ja(code, listedName) });

export const MEDICINES: Medicine[] = [
  { id: "paracetamol", name: "Paracetamol", ingredientIds: ["paracetamol"], products: [
    p("23", "Paracetamol Tablets IP 500 mg", [s("paracetamol", 500)], "tablet", "10's"),
    p("511", "Paracetamol Tablets IP 650 mg", [s("paracetamol", 650)], "tablet", "15's"),
    p("2060", "Paracetamol Tablets IP 1000 Mg", [s("paracetamol", 1000)], "tablet", "10's"),
  ] },
  { id: "ibuprofen", name: "Ibuprofen", ingredientIds: ["ibuprofen"], products: [
    p("15", "Ibuprofen Tablets IP 200 mg", [s("ibuprofen", 200)], "tablet", "10's"),
    p("16", "Ibuprofen Tablets IP 400 mg", [s("ibuprofen", 400)], "tablet", "15's"),
  ] },
  { id: "ibuprofen+paracetamol", name: "Ibuprofen + Paracetamol", ingredientIds: ["ibuprofen", "paracetamol"], products: [
    p("14", "Ibuprofen 400mg and Paracetamol 325mg Tablets IP", [s("ibuprofen", 400), s("paracetamol", 325)], "tablet", "10's"),
  ] },
  { id: "aceclofenac", name: "Aceclofenac", ingredientIds: ["aceclofenac"], products: [
    p("2", "Aceclofenac Tablets IP 100 mg", [s("aceclofenac", 100)], "tablet", "10's"),
  ] },
  { id: "aceclofenac+paracetamol", name: "Aceclofenac + Paracetamol", ingredientIds: ["aceclofenac", "paracetamol"], products: [
    p("1", "Aceclofenac 100mg and Paracetamol 325mg Tablets", [s("aceclofenac", 100), s("paracetamol", 325)], "tablet", "10's"),
  ] },
  { id: "diclofenac", name: "Diclofenac", ingredientIds: ["diclofenac"], products: [
    p("11", "Diclofenac Gastro-Resistant Tablets IP 50 mg", [s("diclofenac", 50)], "tablet", "10's", "gastro-resistant"),
  ] },
  { id: "diclofenac+paracetamol", name: "Diclofenac + Paracetamol", ingredientIds: ["diclofenac", "paracetamol"], products: [
    p("21", "Diclofenac Sodium 50mg and Paracetamol 325mg Tablets IP", [s("diclofenac", 50), s("paracetamol", 325)], "tablet", "10's"),
  ] },
  { id: "azithromycin", name: "Azithromycin", ingredientIds: ["azithromycin"], products: [
    p("18", "Azithromycin Tablets IP 250 mg", [s("azithromycin", 250)], "tablet", "6's"),
    p("72", "Azithromycin Tablets IP 500 mg", [s("azithromycin", 500)], "tablet", "3's"),
  ] },
  // No plain amoxicillin product appears in the Jan Aushadhi list consulted; identity is anchored by RxNorm only.
  { id: "amoxicillin", name: "Amoxicillin", ingredientIds: ["amoxicillin"], products: [] },
  // Jan Aushadhi lists amoxycillin + clavulanic acid only WITH lactic acid bacillus (a different product); the plain
  // combination is evidenced by the GSK India Augmentin 625 Duo prescribing information (brand below).
  { id: "amoxicillin+clavulanic-acid", name: "Amoxicillin + Clavulanic acid", ingredientIds: ["amoxicillin", "clavulanic-acid"], products: [] },
  { id: "cefixime", name: "Cefixime", ingredientIds: ["cefixime"], products: [
    p("54", "Cefixime Tablets IP 100 mg", [s("cefixime", 100)], "tablet", "10's"),
  ] },
  { id: "ciprofloxacin", name: "Ciprofloxacin", ingredientIds: ["ciprofloxacin"], products: [
    p("85", "Ciprofloxacin Hydrochloride Tablets IP 250 mg", [s("ciprofloxacin", 250)], "tablet", "10's"),
    p("86", "Ciprofloxacin Hydrochloride Tablets IP 500 mg", [s("ciprofloxacin", 500)], "tablet", "10's"),
  ] },
  { id: "metronidazole", name: "Metronidazole", ingredientIds: ["metronidazole"], products: [
    p("201", "Metronidazole Tablets IP 200mg", [s("metronidazole", 200)], "tablet", "10's"),
    p("202", "Metronidazole Tablets IP 400mg", [s("metronidazole", 400)], "tablet", "10's"),
  ] },
  { id: "cetirizine", name: "Cetirizine", ingredientIds: ["cetirizine"], products: [
    p("2491", "Cetirizine Tablets IP 5mg", [s("cetirizine", 5)], "tablet", "10's"),
  ] },
  { id: "levocetirizine", name: "Levocetirizine", ingredientIds: ["levocetirizine"], products: [
    p("1683", "Levocetirizine Dihydrochloride Tablets IP 10mg", [s("levocetirizine", 10)], "tablet", "15's"),
  ] },
  { id: "montelukast", name: "Montelukast", ingredientIds: ["montelukast"], products: [
    p("250", "Montelukast Sodium Tablets IP 5mg", [s("montelukast", 5)], "tablet", "10's"),
    p("251", "Montelukast Sodium Tablets IP 10mg", [s("montelukast", 10)], "tablet", "10's"),
  ] },
  { id: "montelukast+levocetirizine", name: "Montelukast + Levocetirizine", ingredientIds: ["montelukast", "levocetirizine"], products: [
    p("252", "Montelukast Sodium 10mg and Levocetirizine 5mg Tablets IP", [s("montelukast", 10), s("levocetirizine", 5)], "tablet", "10's"),
  ] },
  { id: "pantoprazole", name: "Pantoprazole", ingredientIds: ["pantoprazole"], products: [
    p("2038", "Pantoprazole Gastro-Resistance Tablets IP 20mg", [s("pantoprazole", 20)], "tablet", "10's", "gastro-resistant"),
    p("212", "Pantoprazole Gastro Resistant Tablets IP 40 mg", [s("pantoprazole", 40)], "tablet", "10's", "gastro-resistant"),
  ] },
  { id: "omeprazole", name: "Omeprazole", ingredientIds: ["omeprazole"], products: [
    p("207", "Omeprazole Gastro-resistant Capsules IP 20 mg", [s("omeprazole", 20)], "capsule", "10's", "gastro-resistant"),
  ] },
  { id: "domperidone", name: "Domperidone", ingredientIds: ["domperidone"], products: [
    p("186", "Domperidone Tablets IP 10 mg", [s("domperidone", 10)], "tablet", "10's"),
  ] },
  { id: "ondansetron", name: "Ondansetron", ingredientIds: ["ondansetron"], products: [
    p("209", "Ondansetron Tablets IP 4 mg", [s("ondansetron", 4)], "tablet", "10's"),
  ] },
  { id: "dicyclomine", name: "Dicyclomine", ingredientIds: ["dicyclomine"], products: [
    p("183", "Dicyclomine Tablets IP 10mg", [s("dicyclomine", 10)], "tablet", "10's"),
  ] },
  { id: "metformin", name: "Metformin", ingredientIds: ["metformin"], products: [
    p("2706", "Metformin Hydrochloride Tablets IP 250 mg", [s("metformin", 250)], "tablet", "10's"),
    p("145", "Metformin Hydrochloride Tablets IP 500mg", [s("metformin", 500)], "tablet", "10's"),
  ] },
  { id: "glimepiride", name: "Glimepiride", ingredientIds: ["glimepiride"], products: [
    p("137", "Glimepiride Tablets IP 1mg", [s("glimepiride", 1)], "tablet", "10's"),
    p("138", "Glimepiride Tablets IP 2mg", [s("glimepiride", 2)], "tablet", "10's"),
  ] },
  { id: "amlodipine", name: "Amlodipine", ingredientIds: ["amlodipine"], products: [
    p("2490", "Amlodipine Tablets IP 2.5mg", [s("amlodipine", 2.5)], "tablet", "15's"),
    p("264", "Amlodipine Tablets IP 5mg", [s("amlodipine", 5)], "tablet", "10's"),
  ] },
  { id: "telmisartan", name: "Telmisartan", ingredientIds: ["telmisartan"], products: [
    p("299", "Telmisartan Tablets IP 20mg", [s("telmisartan", 20)], "tablet", "10's"),
    p("300", "Telmisartan Tablets IP 40mg", [s("telmisartan", 40)], "tablet", "10's"),
    p("1813", "Telmisartan Tablets IP 80mg", [s("telmisartan", 80)], "tablet", "10's"),
  ] },
  { id: "losartan", name: "Losartan", ingredientIds: ["losartan"], products: [
    p("288", "Losartan Tablets IP 25mg", [s("losartan", 25)], "tablet", "10's"),
    p("289", "Losartan Tablets IP 50mg", [s("losartan", 50)], "tablet", "10's"),
  ] },
  { id: "atorvastatin", name: "Atorvastatin", ingredientIds: ["atorvastatin"], products: [
    p("2076", "Atorvastatin Tablets IP 5mg", [s("atorvastatin", 5)], "tablet", "10's"),
    p("266", "Atorvastatin Tablets IP 10mg", [s("atorvastatin", 10)], "tablet", "10's"),
    p("267", "Atorvastatin Tablets IP 20mg", [s("atorvastatin", 20)], "tablet", "10's"),
    p("456", "Atorvastatin Tablets IP 40 mg", [s("atorvastatin", 40)], "tablet", "10's"),
    p("2148", "Atorvastatin Tablets IP 80mg", [s("atorvastatin", 80)], "tablet", "10's"),
  ] },
  { id: "ors", name: "ORS", ingredientIds: ["ors"], products: [
    p("312", "Oral Rehydration Salts IP 20.5g Sachet (WHO Formula)", [s("ors", 20.5, "g")], "sachet", "1's"),
    p("2449", "Oral Rehydration Salts IP (WHO Formula) Orange Flavour Sachet, 21g", [s("ors", 21, "g")], "sachet", "1's Sachet"),
  ] },
  // Compositions evidenced only by brand documents (needed so brand families can be disambiguated honestly).
  { id: "paracetamol+caffeine", name: "Paracetamol + Caffeine", ingredientIds: ["paracetamol", "caffeine"], products: [] },
  { id: "paracetamol+tramadol", name: "Paracetamol + Tramadol", ingredientIds: ["paracetamol", "tramadol"], products: [] },
];

const doc = (kind: SourceRef["kind"], publisher: string, identifier: string, url: string): SourceRef => ({ kind, publisher, identifier, url, accessed: ACCESSED });

/** Verified brand products. Every entry cites the brand owner's/manufacturer's own document (or a regulator dossier). */
export const BRANDS: Brand[] = [
  { id: "crocin-650", name: "Crocin 650", terms: ["crocin 650"], family: "crocin", medicineId: "paracetamol", strengths: [s("paracetamol", 650)], form: "tablet",
    source: doc("manufacturer_document", "Haleon (crocin.com, India)", "CROCIN 650 PI v3, 17 July 2024", "https://www.crocin.com/content/dam/cf-consumer-healthcare/panadol-reborn/en_IN/pdf-leaflet/Crocin-650-PI-v3.pdf") },
  { id: "crocin-advance", name: "Crocin Advance", terms: ["crocin advance"], family: "crocin", medicineId: "paracetamol", strengths: [s("paracetamol", 500)], form: "tablet",
    source: doc("manufacturer_document", "Haleon (crocin.com, India)", "CROCIN ADVANCE PI v4", "https://www.crocin.com/content/dam/cf-consumer-healthcare/panadol-reborn/en_IN/pdf-leaflet/Crocin-advance-PI-v4_.pdf") },
  { id: "crocin-pain-relief", name: "Crocin Pain Relief", terms: ["crocin pain relief"], family: "crocin", medicineId: "paracetamol+caffeine", strengths: [s("paracetamol", 650), s("caffeine", 50)], form: "tablet",
    source: doc("manufacturer_document", "Haleon (crocin.com, India)", "CROCIN PAIN RELIEF PI version 4, 17 July 2024", "https://www.crocin.com/content/dam/cf-consumer-healthcare/panadol-reborn/en_IN/pdf-leaflet/Crocin-Pain-Relief-PI-ver4.pdf") },
  { id: "calpol-500", name: "Calpol 500", terms: ["calpol 500"], family: "calpol", medicineId: "paracetamol", strengths: [s("paracetamol", 500)], form: "tablet",
    source: doc("manufacturer_document", "GSK India (india-pharma.gsk.com)", "Calpol tablets, oral suspension and paediatric drops — prescribing information", "https://india-pharma.gsk.com/media/3g4mchgd/calpol-tablets-oral-suspension-and-paediatric-drops.pdf") },
  { id: "calpol-650", name: "Calpol 650", terms: ["calpol 650"], family: "calpol", medicineId: "paracetamol", strengths: [s("paracetamol", 650)], form: "tablet",
    source: doc("manufacturer_document", "GSK India (india-pharma.gsk.com)", "Calpol tablets, oral suspension and paediatric drops — prescribing information", "https://india-pharma.gsk.com/media/3g4mchgd/calpol-tablets-oral-suspension-and-paediatric-drops.pdf") },
  { id: "calpol-t", name: "Calpol T", terms: ["calpol t"], family: "calpol", medicineId: "paracetamol+tramadol", strengths: [s("paracetamol", 325), s("tramadol", 37.5)], form: "tablet",
    source: doc("manufacturer_document", "GSK India (india-pharma.gsk.com)", "Calpol-T prescribing information", "https://india-pharma.gsk.com/media/u5ab02wz/calpol-t.pdf") },
  { id: "dolo-650", name: "Dolo 650", terms: ["dolo 650", "dolo-650"], family: "dolo", medicineId: "paracetamol", strengths: [s("paracetamol", 650)], form: "tablet",
    source: doc("manufacturer_document", "Micro Labs Limited", "Therapies — Fever & pain management (Dolo-650, paracetamol)", "https://www.microlabsltd.com/therapy/fever-pain-management") },
  { id: "combiflam", name: "Combiflam", terms: ["combiflam"], family: "combiflam", medicineId: "ibuprofen+paracetamol", strengths: [s("ibuprofen", 400), s("paracetamol", 325)], form: "tablet",
    source: doc("manufacturer_document", "Sanofi Consumer Healthcare India", "Combiflam Tablets API, Jan 2026", "https://www.sanofi.com/assets/countries/india/docs/consumer-healthcare/for-healthcare-professionals/products-information/Combiflam-Tablets-API---Jan-2026.pdf") },
  { id: "brufen", name: "Brufen", terms: ["brufen"], family: "brufen", medicineId: "ibuprofen", strengths: null, form: "tablet",
    source: doc("manufacturer_document", "Abbott", "Brufen (ibuprofen) product page", "https://medicines.abbott.com/product/brufen/") },
  { id: "augmentin-625-duo", name: "Augmentin 625 Duo", terms: ["augmentin 625 duo", "augmentin duo 625", "augmentin 625"], family: "augmentin", medicineId: "amoxicillin+clavulanic-acid", strengths: [s("amoxicillin", 500), s("clavulanic-acid", 125)], form: "tablet",
    source: doc("manufacturer_document", "GSK India (india-pharma.gsk.com)", "Augmentin Duo tablets — prescribing information", "https://india-pharma.gsk.com/media/3wpapw52/augmentin-duo-tablets.pdf") },
  { id: "pan-40", name: "Pan 40", terms: ["pan 40", "pan-40"], family: "pan", medicineId: "pantoprazole", strengths: [s("pantoprazole", 40)], form: "tablet",
    source: doc("manufacturer_document", "Alkem Laboratories", "PAN 20 / PAN 40 (pantoprazole) product information", "https://www.alkemlabs.com/pdf/adverse/PAN.pdf") },
  { id: "pan-20", name: "Pan 20", terms: ["pan 20", "pan-20"], family: "pan", medicineId: "pantoprazole", strengths: [s("pantoprazole", 20)], form: "tablet",
    source: doc("manufacturer_document", "Alkem Laboratories", "PAN 20 / PAN 40 (pantoprazole) product information", "https://www.alkemlabs.com/pdf/adverse/PAN.pdf") },
  { id: "okacet-10", name: "Okacet 10", terms: ["okacet 10"], family: "okacet", medicineId: "cetirizine", strengths: [s("cetirizine", 10)], form: "tablet",
    source: doc("manufacturer_document", "Cipla", "Generic product list — OKACET 10 MG (cetirizine hydrochloride IP 10 mg)", "https://www.cipla.com/generic-product-list") },
  { id: "electral", name: "Electral", terms: ["electral"], family: "electral", medicineId: "ors", strengths: [s("ors", 21.8, "g")], form: "sachet",
    source: doc("regulator_document", "Ethiopian Food and Drug Authority (dossier of FDC Limited product)", "Electral — WHO low-osmolarity ORS, 21.8 g sachet", "https://www.efda.gov.et/wp-content/uploads/2023/11/Electral-zinc-kit_Combipack-of-electral-and-zinc-sulfate-tablets_FDC-Limited.pdf") },
];

/**
 * Brand families that also contain products whose composition we could NOT verify from the brand owner.
 * A bare family name is therefore ambiguous and must be resolved by the doctor.
 */
export const UNMAPPED_FAMILY_VARIANTS: Record<string, string[]> = {
  okacet: ["Okacet Cold", "Okacet Cold Total"],
  dolo: ["Dolo 500", "Dolo Xtraa"],
  brufen: ["Brufen P"],
  augmentin: ["Augmentin 375", "Augmentin DDS", "Augmentin ES", "Augmentin Duo suspension"],
};

export const ingredientById = (id: string) => INGREDIENTS.find((i) => i.id === id) ?? null;
export const medicineById = (id: string | null | undefined) => (id ? MEDICINES.find((m) => m.id === id) ?? null : null);
export const brandById = (id: string | null | undefined) => (id ? BRANDS.find((b) => b.id === id) ?? null : null);

export const fmtStrength = (st: { ingredientId: string; value: number; unit: Unit }[] | null | undefined) =>
  st?.length ? st.map((x) => `${x.value} ${x.unit}`).join(" + ") : null;

/** All strengths with source evidence for a medicine (Jan Aushadhi products + verified brands). */
export function knownStrengths(medicineId: string): { label: string; source: SourceRef; form: DosageForm | null }[] {
  const m = medicineById(medicineId);
  if (!m) return [];
  const out = m.products.map((p) => ({ label: fmtStrength(p.strengths)!, source: p.source, form: p.form as DosageForm | null }));
  for (const b of BRANDS) if (b.medicineId === medicineId && b.strengths) out.push({ label: fmtStrength(b.strengths)!, source: b.source, form: b.form });
  return out;
}

export const REGISTRY_STATS = {
  ingredients: INGREDIENTS.length,
  ingredientsWithRxNorm: INGREDIENTS.filter((i) => i.rxnorm).length,
  medicines: MEDICINES.length,
  janAushadhiProducts: MEDICINES.reduce((n, m) => n + m.products.length, 0),
  verifiedBrands: BRANDS.length,
};
