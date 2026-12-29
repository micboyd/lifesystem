import type { Meal, MealPlanEntry } from '../types'

/** Meals worded the way the library's are, for the cook plan tests. */
const REST = [
    'While it roasts, cook the rice to the packet instructions, drain, and spread it out to cool quickly.',
    'Divide the chicken, veg, sauce and rice between 7 boxes.',
    'To eat: microwave until steaming hot all the way through. Reheat once only.',
]
const meal = (id: string, name: string, ingredients: Meal['ingredients'], method: string[], notes = ''): Meal => ({
    _id: id,
    name,
    types: ['lunch'],
    macros: { calories: 700, protein: 60, carbs: 90, fat: 9 },
    ingredients,
    method,
    notes,
    order: 0,
    createdAt: '',
    updatedAt: '',
})
const g = (name: string, grams: number, items?: number) => ({ name, grams, ...(items ? { items } : {}) })
const CHICKEN = g('Chicken breast (raw)', 228.57)
const RICE = g('Basmati rice (dry)', 107.14)

export const BBQ = meal(
    'bbq',
    'BBQ chicken & broccoli with rice',
    [CHICKEN, g('Broccoli', 128.57), g('BBQ sauce', 30), g('Olive oil', 2.86), RICE],
    [
        'Heat the oven to 200°C fan.',
        'Cut the chicken into 3 cm chunks and the broccoli into florets.',
        'Toss the chicken with the oil and half the BBQ sauce in a large roasting tray. Roast for 15 minutes.',
        'Stir in the broccoli and the rest of the sauce and roast for another 15-20 minutes, until the thickest chicken is 75°C or has no pink left.',
        ...REST,
    ],
    'One box. Peanut allergy: check the BBQ sauce and rice labels.'
)
export const FAJITA = meal(
    'fajita',
    'Fajita chicken & black beans with rice',
    [
        CHICKEN,
        g('Mixed peppers', 85.71),
        g('Red onion', 28.57),
        g('Black beans (tin, drained)', 34.29),
        g('Tomato salsa', 42.86),
        g('Fajita seasoning', 5.71),
        g('Olive oil', 2.86),
        RICE,
    ],
    [
        'Heat the oven to 200°C fan.',
        'Cut the chicken into 3 cm chunks and slice the peppers and onion.',
        'Toss the chicken, peppers and onion with the oil and seasoning in a large roasting tray. Roast for 20 minutes.',
        'Stir in the beans and salsa and roast for another 10-15 minutes, until the thickest chicken is 75°C or has no pink left.',
        ...REST,
    ]
)
export const TIKKA = meal(
    'tikka',
    'Tikka chicken & cauliflower with rice',
    [
        CHICKEN,
        g('Cauliflower', 128.57),
        g('Passata', 57.14),
        g('Plain fat-free Greek yogurt', 57.14),
        g('Tikka spice powder', 5.71),
        g('Olive oil', 2.86),
        RICE,
    ],
    [
        'Heat the oven to 200°C fan.',
        'Cut the chicken into 3 cm chunks and the cauliflower into small florets.',
        'Toss both with the oil, spice powder and half the yogurt in a large roasting tray. Roast for 20 minutes.',
        'Stir in the passata and roast for another 10-15 minutes, until the thickest chicken is 75°C or has no pink left.',
        'Stir in the rest of the yogurt off the heat.',
        ...REST,
    ]
)
export const GREEK = meal(
    'greek',
    'Greek lemon & feta chicken with rice',
    [CHICKEN, g('Courgette', 85.71), g('Cherry tomatoes', 71.43), g('Feta', 28.57), g('Olive oil', 2.86), g('Lemon juice', 8.57), g('Garlic paste', 2.86), g('Dried oregano', 0.86), RICE],
    [
        'Heat the oven to 200°C fan.',
        'Cut the chicken into 3 cm chunks and the courgette into thick half-moons.',
        'Toss the chicken, courgette and tomatoes with the oil, lemon juice, garlic and oregano in a large roasting tray.',
        'Roast for 30-35 minutes, stirring halfway and squashing the tomatoes into a sauce, until the thickest chicken is 75°C or has no pink left.',
        REST[0],
        'Divide the chicken, veg, juices and rice between 7 boxes and crumble over the feta.',
        REST[2],
    ]
)
export const MOZZARELLA = meal(
    'mozzarella',
    'Tomato, basil & mozzarella chicken with rice',
    [CHICKEN, g('Chopped tomatoes (tin)', 114.29), g('Fresh spinach', 114.29), g('Light mozzarella', 35.71), g('Garlic paste', 2.86), g('Dried basil', 0.86), g('Olive oil', 1.43), RICE],
    [
        'Heat the oven to 200°C fan.',
        'Wash the spinach, then wilt it in batches in a large covered pan for 2-3 minutes. Cool it in a colander and squeeze out the water. Cut the chicken into 3 cm chunks.',
        'Toss the chicken with the oil, garlic and basil in a large roasting tray. Roast for 15 minutes.',
        'Stir in the tomatoes and spinach, tear over the mozzarella and roast for another 15-20 minutes, until the thickest chicken is 75°C or has no pink left.',
        ...REST,
    ]
)
export const EGGS = meal('eggs', 'Scrambled eggs on brown toast', [g('Large eggs', 0, 4), g('Wholemeal bread', 80, 2), g('Butter', 5)], [
    'Toast the bread.',
    'Melt the butter in a non-stick pan over a medium-low heat.',
    'Beat the 4 eggs, pour in and stir gently for 2-3 minutes until just set.',
    'Season and serve on the toast.',
])
export const YOGURT = meal('yogurt', 'Protein yogurt pot & banana', [g('Banana', 120, 1)], ['No prep.'])
/** The rest of the boxed recipes: same shape, their own veg, sauce and timings. */
const boxed = (id: string, name: string, extras: Meal['ingredients'], prep: string, ...cook: string[]) =>
    meal(id, name, [CHICKEN, ...extras, RICE], ['Heat the oven to 200°C fan.', prep, ...cook, ...REST])
const DONE = 'until the thickest chicken is 75°C or has no pink left.'
export const OTHERS = [
    boxed('peri', 'Peri-peri chicken with rice', [g('Mixed peppers', 100), g('Red onion', 42.86), g('Passata', 57.14), g('Peri-peri seasoning', 3.57), g('Olive oil', 5)],
        'Cut the chicken into 3 cm chunks and slice the peppers and onion.',
        'Toss the chicken, peppers and onion with the oil and seasoning in a large roasting tray. Roast for 20 minutes.',
        `Stir in the passata and roast for another 10-15 minutes, ${DONE}`),
    boxed('honey', 'Honey, soy & ginger chicken with rice', [g('Green beans', 128.57), g('Reduced-salt soy sauce', 17.14), g('Honey', 10), g('Garlic and ginger paste', 8.57), g('Olive oil', 2.86)],
        'Cut the chicken into 3 cm chunks and trim the beans.',
        'Toss the chicken with the oil, soy, honey and garlic and ginger paste in a large roasting tray. Roast for 15 minutes.',
        `Stir in the beans and roast for another 15-20 minutes, ${DONE}`),
    boxed('creamy', 'Creamy garlic & herb chicken with rice', [g('Mushrooms', 85.71), g('Fresh peas (podded)', 57.14), g('Light garlic and herb soft cheese', 42.86), g('Olive oil', 1.43)],
        'Cut the chicken into 3 cm chunks and halve the mushrooms.',
        'Toss both with the oil in a large roasting tray. Roast for 20 minutes.',
        `Stir in the soft cheese and peas and roast for another 10-15 minutes, ${DONE}`),
    boxed('paprika', 'Smoky paprika chicken & chickpeas with rice', [g('Mixed peppers', 85.71), g('Passata', 71.43), g('Chickpeas (tin, drained)', 34.29), g('Garlic paste', 2.86), g('Smoked paprika', 2.14), g('Olive oil', 2.86)],
        'Cut the chicken into 3 cm chunks and slice the peppers.',
        'Toss both with the oil, garlic and paprika in a large roasting tray. Roast for 20 minutes.',
        `Stir in the passata and chickpeas and roast for another 10-15 minutes, ${DONE}`),
    boxed('chilli-sweet', 'Sweet chilli chicken with rice', [g('Mixed peppers', 71.43), g('Fresh sweetcorn (kernels)', 42.86), g('Sweet chilli sauce', 30), g('Olive oil', 2.86)],
        'Cut the chicken into 3 cm chunks, slice the peppers and cut the sweetcorn kernels off the cobs.',
        'Toss the chicken and peppers with the oil and half the sauce in a large roasting tray. Roast for 20 minutes.',
        `Stir in the sweetcorn and the rest of the sauce and roast for another 10-15 minutes, ${DONE}`),
    boxed('chilli', 'Chilli chicken & kidney beans with rice', [g('Chopped tomatoes (tin)', 114.29), g('Mixed peppers', 57.14), g('Kidney beans (tin, drained)', 34.29), g('Chilli con carne seasoning', 5.71), g('Olive oil', 2.86)],
        'Cut the chicken into 3 cm chunks and slice the peppers.',
        'Toss both with the oil and seasoning in a large roasting tray. Roast for 15 minutes.',
        `Stir in the tomatoes and beans and roast for another 15-20 minutes, ${DONE}`),
]
export const BOXED = [BBQ, FAJITA, TIKKA, GREEK, MOZZARELLA, ...OTHERS]
/** Newer wording: trays by number, a sauce of its own, and things added late. */
export const THAI = meal(
    'thai',
    'Thai green chicken & beans with rice',
    [g('Chicken breast (raw)', 225), g('Green beans', 150), g('Coconut milk (full fat)', 75), g('Thai green curry paste', 25), g('Basmati rice (dry)', 110)],
    [
        'Heat the oven to 200°C fan. Cut the chicken into 3 cm chunks.',
        'Toss the chicken and beans with a quarter of the curry paste. Roast on 2 large trays for 30-35 minutes, until the chicken has no pink left or is 75°C in the middle.',
        'Boil the rice, drain and spread it out to cool quickly.',
        'Sauce: fry the rest of the paste for 1 minute, add the coconut milk and simmer until it coats a spoon.',
        'Box the rice, chicken and beans, leaving the tray juices behind. Spoon the sauce over.',
        'To eat: microwave until steaming hot all the way through. Reheat once only.',
    ]
)
export const CREAMY = meal(
    'creamy',
    'Creamy chicken, broccoli & potatoes',
    [g('Chicken breast (raw)', 230), g('Broccoli', 150), g('New potatoes', 430), g('Light soft cheese', 90), g('Passata', 100), g('Olive oil', 8)],
    [
        'Heat the oven to 200°C fan. Cut the chicken into 3 cm chunks and the broccoli into florets.',
        'Toss the chicken with the oil and salt. Roast on 2 large trays for 30-35 minutes, adding the broccoli for the last 15, until the chicken has no pink left or is 75°C in the middle.',
        'Boil the halved potatoes for 15-20 minutes and drain, keeping a mug of the water.',
        'Sauce: simmer the passata for 10-15 minutes until thick, then stir in the soft cheese off the heat. Loosen with a splash of the potato water.',
        'Box the potatoes, chicken and broccoli, leaving the tray juices behind. Spoon the sauce over.',
    ]
)

export const ALL_MEALS = [...BOXED, EGGS, YOGURT]

let n = 0
export const entry = (m: Meal, date: string, extra: Partial<MealPlanEntry> = {}): MealPlanEntry => ({
    _id: `e${n++}`,
    date,
    slot: 'lunch',
    meal: m._id,
    name: m.name,
    macros: m.macros,
    status: 'planned',
    extra: false,
    order: 0,
    createdAt: '',
    updatedAt: '',
    ...extra,
})

/** A real week: 2 BBQ, 6 fajita, 6 tikka, eggs and yogurt every day. */
export function busyWeek(): MealPlanEntry[] {
    const days = ['28', '29', '30', '31'].map((d) => `2026-12-${d}`).concat(['01', '02', '03'].map((d) => `2027-01-${d}`))
    return days.flatMap((d, i) => [
        entry(EGGS, d),
        entry(YOGURT, d),
        entry(i < 2 ? BBQ : FAJITA, d),
        entry(i === 1 ? FAJITA : TIKKA, d),
    ])
}
