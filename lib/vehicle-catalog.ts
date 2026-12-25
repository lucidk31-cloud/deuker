import {
  DamageCategoryDefinition,
  ModelRegistryEntry,
  TestCaseDefinition,
  VehicleBodyType,
  VehiclePartDefinition,
} from './types';

export const VEHICLE_BODY_TYPES: Array<{ id: VehicleBodyType; label: string }> = [
  { id: 'hatchback', label: 'Hatchback' },
  { id: 'sedan', label: 'Sedan' },
  { id: 'suv', label: 'SUV' },
  { id: 'stationwagen', label: 'Stationwagen' },
  { id: 'coupe', label: 'Coupé' },
  { id: 'cabriolet', label: 'Cabriolet' },
  { id: 'bestelbus', label: 'Bestelbus' },
  { id: 'personenbus', label: 'Personenbus' },
  { id: 'ev', label: 'Elektrisch voertuig (EV)' },
];

export const ALL_VEHICLE_PARTS: VehiclePartDefinition[] = [
  // VOORZIJDE
  { id: 'front_bumper', label: 'Voorbumper', side: 'front', mandatoryInFullScan: true, meshKey: 'front_bumper' },
  { id: 'hood', label: 'Motorkap', side: 'front', mandatoryInFullScan: true, meshKey: 'hood' },
  { id: 'grille', label: 'Grille', side: 'front', mandatoryInFullScan: true, meshKey: 'grille' },
  { id: 'left_headlight', label: 'Linkerkoplamp', side: 'front', mandatoryInFullScan: true, meshKey: 'left_headlight' },
  { id: 'right_headlight', label: 'Rechterkoplamp', side: 'front', mandatoryInFullScan: true, meshKey: 'right_headlight' },
  { id: 'windshield', label: 'Voorruit', side: 'front', mandatoryInFullScan: true, meshKey: 'windshield' },
  { id: 'front_plate', label: 'Kentekenplaat voor', side: 'front', mandatoryInFullScan: true, meshKey: 'front_bumper' },
  { id: 'fog_lights', label: 'Mistlampen', side: 'front', mandatoryInFullScan: false, meshKey: 'front_bumper' },
  { id: 'front_lip', label: 'Onderlip voor', side: 'front', mandatoryInFullScan: false, limitedInStandardWalkaround: true, meshKey: 'front_bumper' },
  { id: 'front_left_fender', label: 'Linkervoorscherm', side: 'front', mandatoryInFullScan: true, meshKey: 'front_left_fender' },
  { id: 'front_right_fender', label: 'Rechtervoorscherm', side: 'front', mandatoryInFullScan: true, meshKey: 'front_right_fender' },

  // LINKERZIJDE
  { id: 'left_front_door', label: 'Linkervoorportier', side: 'left', mandatoryInFullScan: true, meshKey: 'left_front_door' },
  { id: 'left_rear_door', label: 'Linkerachterportier', side: 'left', mandatoryInFullScan: true, excludedBodyTypes: ['coupe', 'cabriolet'], meshKey: 'left_rear_door' },
  { id: 'left_mirror', label: 'Linkerbuitenspiegel', side: 'left', mandatoryInFullScan: true, meshKey: 'left_mirror' },
  { id: 'left_sill', label: 'Linkerdorpel', side: 'left', mandatoryInFullScan: true, meshKey: 'left_sill' },
  { id: 'left_front_window', label: 'Linkervoorruit zijraam', side: 'left', mandatoryInFullScan: false, meshKey: 'left_front_door' },
  { id: 'left_rear_window', label: 'Linkerachterruit zijraam', side: 'left', mandatoryInFullScan: false, excludedBodyTypes: ['bestelbus'], meshKey: 'left_rear_door' },
  { id: 'rear_left_quarter', label: 'Linkerachterscherm', side: 'left', mandatoryInFullScan: true, meshKey: 'rear_left_quarter' },
  { id: 'left_door_handles', label: 'Deurgrepen links', side: 'left', mandatoryInFullScan: false, meshKey: 'left_front_door' },
  { id: 'left_wheel_arches', label: 'Wielkasten links', side: 'left', mandatoryInFullScan: false, meshKey: 'front_left_fender' },

  // RECHTERZIJDE
  { id: 'right_front_door', label: 'Rechtervoorportier', side: 'right', mandatoryInFullScan: true, meshKey: 'right_front_door' },
  { id: 'right_rear_door', label: 'Rechterachterportier', side: 'right', mandatoryInFullScan: true, excludedBodyTypes: ['coupe', 'cabriolet'], meshKey: 'right_rear_door' },
  { id: 'right_mirror', label: 'Rechterbuitenspiegel', side: 'right', mandatoryInFullScan: true, meshKey: 'right_mirror' },
  { id: 'right_sill', label: 'Rechterdorpel', side: 'right', mandatoryInFullScan: true, meshKey: 'right_sill' },
  { id: 'right_front_window', label: 'Rechtervoorruit zijraam', side: 'right', mandatoryInFullScan: false, meshKey: 'right_front_door' },
  { id: 'right_rear_window', label: 'Rechterachterruit zijraam', side: 'right', mandatoryInFullScan: false, excludedBodyTypes: ['bestelbus'], meshKey: 'right_rear_door' },
  { id: 'rear_right_quarter', label: 'Rechterachterscherm', side: 'right', mandatoryInFullScan: true, meshKey: 'rear_right_quarter' },
  { id: 'right_door_handles', label: 'Deurgrepen rechts', side: 'right', mandatoryInFullScan: false, meshKey: 'right_front_door' },
  { id: 'right_wheel_arches', label: 'Wielkasten rechts', side: 'right', mandatoryInFullScan: false, meshKey: 'front_right_fender' },

  // ACHTERZIJDE
  { id: 'rear_bumper', label: 'Achterbumper', side: 'rear', mandatoryInFullScan: true, meshKey: 'rear_bumper' },
  { id: 'tailgate', label: 'Achterklep / kofferdeksel', side: 'rear', mandatoryInFullScan: true, meshKey: 'tailgate' },
  { id: 'rear_window', label: 'Achterruit', side: 'rear', mandatoryInFullScan: true, excludedBodyTypes: ['bestelbus'], meshKey: 'rear_window' },
  { id: 'left_taillight', label: 'Linkerachterlicht', side: 'rear', mandatoryInFullScan: true, meshKey: 'left_taillight' },
  { id: 'right_taillight', label: 'Rechterachterlicht', side: 'rear', mandatoryInFullScan: true, meshKey: 'right_taillight' },
  { id: 'rear_plate', label: 'Achterkenteken', side: 'rear', mandatoryInFullScan: true, meshKey: 'rear_bumper' },
  { id: 'diffuser', label: 'Diffuser', side: 'rear', mandatoryInFullScan: false, meshKey: 'rear_bumper' },
  { id: 'exhaust', label: 'Uitlaatdelen', side: 'rear', mandatoryInFullScan: false, excludedBodyTypes: ['ev'], meshKey: 'rear_bumper' },
  { id: 'spoiler', label: 'Spoiler', side: 'rear', mandatoryInFullScan: false, meshKey: 'tailgate' },

  // BOVENZIJDE
  { id: 'roof', label: 'Dak', side: 'top', mandatoryInFullScan: false, limitedInStandardWalkaround: true, excludedBodyTypes: ['cabriolet'], meshKey: 'roof' },
  { id: 'panoramic_roof', label: 'Panoramadak / cabriodak', side: 'top', mandatoryInFullScan: false, limitedInStandardWalkaround: true, meshKey: 'roof' },
  { id: 'roof_rails', label: 'Dakrails', side: 'top', mandatoryInFullScan: false, limitedInStandardWalkaround: true, bodyTypes: ['suv', 'stationwagen', 'personenbus'], meshKey: 'roof' },
  { id: 'antenna', label: 'Antenne', side: 'top', mandatoryInFullScan: false, limitedInStandardWalkaround: true, meshKey: 'roof' },

  // WIELEN EN BANDEN
  { id: 'wheel_fl_rim', label: 'Linkervoorvelg', side: 'wheels', mandatoryInFullScan: true, meshKey: 'wheel_fl' },
  { id: 'wheel_fr_rim', label: 'Rechtervoorvelg', side: 'wheels', mandatoryInFullScan: true, meshKey: 'wheel_fr' },
  { id: 'wheel_rl_rim', label: 'Linkerachtervelg', side: 'wheels', mandatoryInFullScan: true, meshKey: 'wheel_rl' },
  { id: 'wheel_rr_rim', label: 'Rechterachtervelg', side: 'wheels', mandatoryInFullScan: true, meshKey: 'wheel_rr' },
  { id: 'tire_fl', label: 'Band linksvoor (wang & loopvlak)', side: 'wheels', mandatoryInFullScan: true, limitedInStandardWalkaround: true, meshKey: 'wheel_fl' },
  { id: 'tire_fr', label: 'Band rechtsvoor (wang & loopvlak)', side: 'wheels', mandatoryInFullScan: true, limitedInStandardWalkaround: true, meshKey: 'wheel_fr' },
  { id: 'tire_rl', label: 'Band linksachter (wang & loopvlak)', side: 'wheels', mandatoryInFullScan: true, limitedInStandardWalkaround: true, meshKey: 'wheel_rl' },
  { id: 'tire_rr', label: 'Band rechtsachter (wang & loopvlak)', side: 'wheels', mandatoryInFullScan: true, limitedInStandardWalkaround: true, meshKey: 'wheel_rr' },
];

export function getPartsForBodyType(bodyType: VehicleBodyType): VehiclePartDefinition[] {
  return ALL_VEHICLE_PARTS.filter((part) => {
    if (part.bodyTypes && !part.bodyTypes.includes(bodyType)) return false;
    if (part.excludedBodyTypes && part.excludedBodyTypes.includes(bodyType)) return false;
    return true;
  });
}

export const DAMAGE_CATEGORIES: DamageCategoryDefinition[] = [
  // CARROSSERIE
  { id: 'scratch', label: 'Kras', group: 'carrosserie', supportTier: 'supported' },
  { id: 'fine_scratch', label: 'Fijne kras (oppervlakkig)', group: 'carrosserie', supportTier: 'experimental' },
  { id: 'deep_scratch', label: 'Diepe kras (tot grondlak/metaal)', group: 'carrosserie', supportTier: 'supported' },
  { id: 'dent', label: 'Deuk', group: 'carrosserie', supportTier: 'supported' },
  { id: 'large_dent', label: 'Grote deuk / plaatwerkvervorming', group: 'carrosserie', supportTier: 'supported' },
  { id: 'paint_chip', label: 'Steenslag / lakschilfer', group: 'carrosserie', supportTier: 'experimental' },
  { id: 'paint_transfer', label: 'Lakoverdracht / veeg', group: 'carrosserie', supportTier: 'supported' },
  { id: 'scuff', label: 'Schaafplek', group: 'carrosserie', supportTier: 'supported' },
  { id: 'abrasion', label: 'Slijtageplek / schuurspoor', group: 'carrosserie', supportTier: 'supported' },
  { id: 'crack', label: 'Scheur in kunststof/paneel', group: 'carrosserie', supportTier: 'supported' },
  { id: 'deformation', label: 'Vervorming', group: 'carrosserie', supportTier: 'supported' },
  { id: 'broken_part', label: 'Gebroken onderdeel', group: 'carrosserie', supportTier: 'supported' },
  { id: 'missing_part', label: 'Ontbrekend onderdeel', group: 'carrosserie', supportTier: 'supported' },
  { id: 'panel_misalignment', label: 'Naad- / paneelafwijking', group: 'carrosserie', supportTier: 'experimental' },
  { id: 'bumper_damage', label: 'Bumperschade', group: 'carrosserie', supportTier: 'supported' },
  { id: 'corrosion', label: 'Roest / corrosie', group: 'carrosserie', supportTier: 'experimental' },

  // GLAS EN VERLICHTING
  { id: 'windshield_crack', label: 'Scheur in voorruit', group: 'glas_verlichting', supportTier: 'supported' },
  { id: 'stone_chip', label: 'Sterretje / steenslag in glas', group: 'glas_verlichting', supportTier: 'experimental' },
  { id: 'broken_glass', label: 'Gebroken glas', group: 'glas_verlichting', supportTier: 'supported' },
  { id: 'damaged_headlight', label: 'Beschadigde koplamp', group: 'glas_verlichting', supportTier: 'supported' },
  { id: 'damaged_taillight', label: 'Beschadigd achterlicht', group: 'glas_verlichting', supportTier: 'supported' },
  { id: 'broken_mirror', label: 'Beschadigde spiegel / spiegelkap', group: 'glas_verlichting', supportTier: 'supported' },

  // VELGEN
  { id: 'curb_rash', label: 'Stoeprandschade velg', group: 'velgen', supportTier: 'supported' },
  { id: 'rim_scratch', label: 'Velgkras', group: 'velgen', supportTier: 'supported' },
  { id: 'rim_deformation', label: 'Velgvervorming', group: 'velgen', supportTier: 'experimental' },
  { id: 'rim_crack', label: 'Scheur in velg', group: 'velgen', supportTier: 'experimental', safetyDisclaimer: 'Visuele RGB-indicatie — laat velg fysiek keuren.' },
  { id: 'missing_wheel_cap', label: 'Ontbrekende wielkap / naafkap', group: 'velgen', supportTier: 'supported' },
  { id: 'rim_paint_damage', label: 'Velglakschade', group: 'velgen', supportTier: 'supported' },
  { id: 'bent_rim', label: 'Kromme velg', group: 'velgen', supportTier: 'experimental', safetyDisclaimer: 'Visuele RGB-indicatie — fysieke uitlijning/balancering vereist.' },

  // BANDEN (strict RGB safety disclaimer per section 08)
  { id: 'visibly_flat_tire', label: 'Zichtbaar zachte/platte band', group: 'banden', supportTier: 'experimental', safetyDisclaimer: 'Geen definitieve uitspraak over bandenspanning op basis van RGB-beeld; meet fysiek.' },
  { id: 'sidewall_damage', label: 'Bandwangbeschadiging', group: 'banden', supportTier: 'experimental', safetyDisclaimer: 'Fysieke bandcontrole vereist voor verkeersveiligheid.' },
  { id: 'visible_cut', label: 'Zichtbare snee in band', group: 'banden', supportTier: 'experimental', safetyDisclaimer: 'Fysieke bandcontrole vereist.' },
  { id: 'visible_crack', label: 'Zichtbare droogtescheur band', group: 'banden', supportTier: 'experimental', safetyDisclaimer: 'Fysieke bandcontrole vereist.' },
  { id: 'bulge', label: 'Bult op bandwang', group: 'banden', supportTier: 'experimental', safetyDisclaimer: 'Fysieke bandcontrole direct vereist.' },
  { id: 'foreign_object', label: 'Vreemd voorwerp in band', group: 'banden', supportTier: 'experimental', safetyDisclaimer: 'Fysieke controle op lekkage vereist.' },
  { id: 'visible_abnormal_wear', label: 'Zichtbare afwijkende bandenslijtage', group: 'banden', supportTier: 'experimental', safetyDisclaimer: 'Meet profieldiepte altijd fysiek.' },

  // OVERIG
  { id: 'unexpected_visual_change', label: 'Onverwachte visuele verandering (geen bevestigde schade)', group: 'overig', supportTier: 'supported' },
];

export const TESTLAB_BENCHMARK_CASES: TestCaseDefinition[] = [
  { id: 'TEST-01', code: 'TEST 01', title: 'Volledig onbeschadigde auto', description: 'Controleert false-positive rate op een schoon, onbeschadigd voertuig.', focusArea: 'False Positives', requiresReferencePair: false },
  { id: 'TEST-02', code: 'TEST 02', title: 'Auto met duidelijke bumperschade', description: 'Verifieert detectie, clustering en lokalisatie van zichtbare bumperschade.', focusArea: 'Recall & Clustering', requiresReferencePair: false },
  { id: 'TEST-03', code: 'TEST 03', title: 'Auto met kleine kras', description: 'Test detectiegevoeligheid op subtiele lakkrassen (global + detailregio).', focusArea: 'Fijne schade', requiresReferencePair: false },
  { id: 'TEST-04', code: 'TEST 04', title: 'Bestaande schade blijft onveranderd', description: 'Referentie + retourvideo: bestaande schade moet KNOWN_DAMAGE worden.', focusArea: 'Reference Matching', requiresReferencePair: true },
  { id: 'TEST-05', code: 'TEST 05', title: 'Auto met één nieuwe beschadiging', description: 'Referentie + retourvideo met exact één nieuwe schade (NEW_DAMAGE).', focusArea: 'Change Detection', requiresReferencePair: true },
  { id: 'TEST-06', code: 'TEST 06', title: 'Natte auto met waterdruppels', description: 'Controleert filtering tegen waterdruppels en natte lakreflecties.', focusArea: 'Reflectie/Water', requiresReferencePair: false },
  { id: 'TEST-07', code: 'TEST 07', title: 'Zwarte auto met sterke reflecties', description: 'Spiegelende donkere lak met gebouwen/personen in reflectie.', focusArea: 'Reflectiefiltering', requiresReferencePair: false },
  { id: 'TEST-08', code: 'TEST 08', title: 'Witte auto in fel zonlicht', description: 'Overbelichting en laag contrast op witte carrosserie.', focusArea: 'Belichting', requiresReferencePair: false },
  { id: 'TEST-09', code: 'TEST 09', title: 'Velg met stoeprandschade', description: 'Specifieke detectie op lichtmetalen velg zonder spaken als schade te zien.', focusArea: 'Velgen', requiresReferencePair: false },
  { id: 'TEST-10', code: 'TEST 10', title: 'Normale band met zichtbare letters', description: 'DENTRA-les B: bandenletters/logo’s mogen geen schade veroorzaken.', focusArea: 'Band-filtering', requiresReferencePair: false },
  { id: 'TEST-11', code: 'TEST 11', title: 'Band met zeepbellen (close-up)', description: 'DENTRA-les C: mag niet als lekke band of volledige scan worden gemarkeerd.', focusArea: 'Partial Scan & Zeep', requiresReferencePair: false },
  { id: 'TEST-12', code: 'TEST 12', title: 'Beschadigde bandwang', description: 'Experimentele detectie van zichtbare bandwangbeschadiging met veiligheidsmelding.', focusArea: 'Banden (Exp)', requiresReferencePair: false },
  { id: 'TEST-13', code: 'TEST 13', title: 'Toegevoegd tijdelijk voorwerp', description: 'DENTRA-les G: armband/sticker/object wordt UNEXPECTED_VISUAL_CHANGE.', focusArea: 'Visuele verandering', requiresReferencePair: true },
  { id: 'TEST-14', code: 'TEST 14', title: 'Gedeeltelijke opname van één onderdeel', description: 'Systeem moet gedeeltelijke scan herkennen en ontbrekende delen melden.', focusArea: 'Coverage Gate', requiresReferencePair: false },
  { id: 'TEST-15', code: 'TEST 15', title: 'Te snel opgenomen video', description: 'Bewegingsonscherpte-detector moet waarschuwen en slechte frames afwijzen.', focusArea: 'Motion Blur', requiresReferencePair: false },
  { id: 'TEST-16', code: 'TEST 16', title: 'Onscherpe video', description: 'Lage Laplacian-scherpte mag niet leiden tot valse "geen schade"-conclusie.', focusArea: 'Scherptegrens', requiresReferencePair: false },
  { id: 'TEST-17', code: 'TEST 17', title: 'Slechte verlichting / parkeergarage', description: 'Detectie van onderbelichting en instructie voor zaklamp/heropname.', focusArea: 'Low-light', requiresReferencePair: false },
  { id: 'TEST-18', code: 'TEST 18', title: 'Twee vergelijkbare auto’s, ander kenteken', description: 'Voertuig-ID scheiding voorkomt samenvoegen van verschillende dossiers.', focusArea: 'Identiteit', requiresReferencePair: true },
  { id: 'TEST-19', code: 'TEST 19', title: 'Herstelde schade', description: 'Bestaande schade verdwenen bij voldoende zichtbaarheid -> POSSIBLY_REPAIRED.', focusArea: 'Reparatiedetectie', requiresReferencePair: true },
  { id: 'TEST-20', code: 'TEST 20', title: 'Bestaande schade groter geworden', description: 'Uitgebreide schade op zelfde onderdeel -> POSSIBLY_WORSENED.', focusArea: 'Verergering', requiresReferencePair: true },
];

export const INITIAL_MODEL_REGISTRY: ModelRegistryEntry[] = [
  {
    id: 'deuker-local-cv-v1',
    name: 'DEUKER Eigen CV-Engine (Zonder AI · 100% lokaal)',
    provider: 'On-device Canvas Computer Vision (geen API-key nodig)',
    version: 'deuker-local-cv-1.0',
    stage: 'candidate',
    active: false,
    requiresPaidKey: false,
    capabilities: [
      'Volledige schadedetectie zonder externe AI of API-key',
      'Kras-, deukdipool- & lakafwijkingsdetectie (Sobel + PCA + chroma)',
      'Glare-gemaskeerde reflectie- en textuurfiltering',
      'Werkt 100% offline in de browser (ook op iPhone 16)',
    ],
    notes: 'Ingebouwde deterministische computer-vision engine. Heuristieke scores zonder kalibratie; geen onderdeelherkenning zonder AI.',
  },
  {
    id: 'deuker-hybrid-helium-v1',
    name: 'DEUKER Hybride Vision (Eigen CV + Gemini Helium)',
    provider: 'On-device Eigen CV + Google Gemini Interactions API (gratis sleutel)',
    version: 'gemini-helium',
    stage: 'candidate',
    active: true,
    requiresPaidKey: false,
    capabilities: [
      'Ingebouwde Eigen CV-schadedetectie op alle keyframes',
      'Scherpte-, belichtings-, reflectie- & blur-meting',
      'Multimodale onderdeel- & schadedetectie (gratis Gemini Helium)',
      'Automatische fallback naar Eigen CV bij offline/fout',
    ],
    notes: 'Standaard actief: combineert lokale CV-detectie met optionele gratis Gemini Helium verificatie zonder gesimuleerde scores.',
  },
  {
    id: 'deuker-carbon-high-thinking',
    name: 'DEUKER Diepe Verificatie (Gemini 4 Carbon High Thinking)',
    provider: 'Google Gemini Interactions API (betaalde API-sleutel vereist)',
    version: 'gemini-4-carbon',
    stage: 'experimental',
    active: false,
    requiresPaidKey: true,
    capabilities: [
      'Hoog-redenerende schadeverificatie (thinking_level: high)',
      'Complexe reflectie-vs-kras beoordeling',
      'Geavanceerde referentievergelijking',
    ],
    notes: 'Volledige server-side integratie aanwezig; vereist een gekoppelde betaalde Gemini API-sleutel in Instellingen > Secrets.',
  },
  {
    id: 'deuker-deep-research-agent',
    name: 'Gemini Deep Research Agent (Autonoom AI-onderzoek)',
    provider: 'Google Gemini Interactions API (betaalde API-sleutel vereist)',
    version: 'deep-research-preview-04-2026',
    stage: 'research',
    active: false,
    requiresPaidKey: true,
    capabilities: [
      'Autonoom webonderzoek met bronvermelding',
      'Model- & datasetvergelijking',
      'Live voortgangsstappen en onderzoekssamenvattingen',
    ],
    notes: 'Server-side background + polling route geïmplementeerd; vereist betaalde API-sleutel.',
  },
  {
    id: 'deuker-python-yolo11-onnx',
    name: 'DEUKER Python/ONNX Pipeline (YOLO11-Seg + LightGlue)',
    provider: 'Zelfstandige Python-module (/python-service)',
    version: 'yolo11m-seg-skeleton-0.1',
    stage: 'research',
    active: false,
    requiresPaidKey: false,
    capabilities: [
      'Reproduceerbare trainingsscripts (CarDD / TyreNet)',
      'FastAPI lokale GPU/CPU inference-service',
      'ONNX / CoreML exportpipeline',
    ],
    notes: 'Nog niet getraind op productiedata — gereed voor externe GPU-training en lokale inzet.',
  },
];

export function getPartLabel(partId: string): string {
  return ALL_VEHICLE_PARTS.find((p) => p.id === partId)?.label ?? partId;
}

export function getCategoryDefinition(categoryId: string): DamageCategoryDefinition {
  return (
    DAMAGE_CATEGORIES.find((c) => c.id === categoryId) ?? {
      id: categoryId,
      label: categoryId,
      group: 'overig',
      supportTier: 'experimental',
    }
  );
}
