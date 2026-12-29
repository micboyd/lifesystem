import { describe, expect, it } from 'vitest'
import { aisleOf, type Aisle } from './aisles'

describe('aisleOf', () => {
    // Every kind of name in the meal library.
    const WHERE: Record<Exclude<Aisle, never>, string[]> = {
        'Fruit and veg': ['Apple', 'Banana', 'Blueberries', 'Broccoli', 'Cherry tomatoes', 'Fresh ginger', 'Fresh peas (podded)', 'Fresh sweetcorn (kernels)', 'Green beans', 'Kiwi', 'Mixed peppers', 'New potatoes', 'Red onion', 'Salad leaves', 'Sweet potato', 'White cabbage', 'Leeks'],
        'Meat and fish': ['Chicken breast (raw)', 'Cooked chicken breast slices', 'Lean beef mince (5% fat)', 'Lean beef strips (raw)', 'Salmon fillet (raw)', 'Turkey breast mince (2% fat)'],
        'Dairy and eggs': ['Butter', 'Feta', 'High protein pudding pot (200 g)', 'Large eggs', 'Light garlic and herb soft cheese', 'Low-fat cottage cheese', 'Plain fat-free Greek yogurt', 'Plain skyr', 'Semi-skimmed milk', 'Parmesan'],
        Bakery: ['Wholemeal bread', 'Wholemeal wrap'],
        Cupboard: ['Basmati rice (dry)', 'BBQ sauce', 'Black beans (tin, drained)', 'Butter beans (tin, drained)', 'Chipotle paste', 'Chopped tomatoes (tin)', 'Coconut milk (full fat)', 'Light coconut milk', 'Garlic and ginger paste', 'Lemon juice', 'Oatcakes', 'Olives', 'Passata', 'Pearl barley (dry)', 'Penne (dry)', 'Red lentils (dry)', 'Reduced-salt soy sauce', 'Sweet chilli sauce', 'Thai green curry paste', 'Tomato puree', 'Tomato salsa'],
        Frozen: ['Frozen mixed berries'],
        'Check you have': ['Chilli con carne seasoning', 'Cornflour', 'Dried basil', 'Ground cumin', 'Honey', 'Mild chilli powder', 'Olive oil', 'Reduced-salt stock cube', 'Smoked paprika', 'Tikka spice powder', 'Sesame oil'],
        Other: ['Foil', 'Kitchen roll', 'Birthday card'],
    }
    for (const [aisle, names] of Object.entries(WHERE))
        it(aisle, () => {
            expect(names.map((n) => [n, aisleOf(n)])).toEqual(names.map((n) => [n, aisle]))
        })
})
