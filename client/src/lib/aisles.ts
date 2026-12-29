/**
 * Where a thing is in the shop, from its name, so the list runs in the order
 * you walk. First match wins: "Light coconut milk" is a cupboard thing before
 * it's milk. Anything not recognised goes under Other.
 */

export const AISLES = ['Fruit and veg', 'Meat and fish', 'Dairy and eggs', 'Bakery', 'Cupboard', 'Frozen', 'Other', 'Check you have'] as const
export type Aisle = (typeof AISLES)[number]

const RULES: [Aisle, RegExp][] = [
    ['Frozen', /\b(?:frozen|ice cream)\b/],
    ['Other', /\b(?:foil|cling ?film|(?:kitchen|toilet|loo) rolls?|bin bags?|washing|sponges?|soap|shampoo|toothpaste|wipes|tablets)\b/],
    // Bought once in a while and used a spoon at a time.
    [
        'Check you have',
        /\b(?:dried (?!fruit|apricot|mango)|ground (?!beef|pork|turkey|lamb|coffee)|(?:chilli|curry|spice|garlic|onion|baking) powder|seasoning|spices?|paprika|cumin|cinnamon|turmeric|nutmeg|oregano|allspice|oil|vinegar|(?<!-)salt|black pepper|stock|cornflour|flour|sugar|honey|mustard)\b/,
    ],
    [
        'Cupboard',
        /\b(?:tin(?:ned)?|dry|paste|sauce|salsa|passata|pur[eé]e|coconut milk|juice|mayo|mayonnaise|ketchup|jam|peanut butter|almond butter|rice|pasta|penne|spaghetti|noodles?|couscous|bulgur|quinoa|barley|lentils?|chickpeas|(?:kidney|black|butter|baked|cannellini) beans|oats|oatcakes?|crackers?|cereal|granola|olives|nuts|almonds|seeds|protein powder|whey|coffee|tea)\b/,
    ],
    ['Meat and fish', /\b(?:chicken|turkey|beef|pork|lamb|mince|steaks?|sausages?|bacon|ham|salmon|cod|haddock|tuna|prawns?|fish)\b/],
    ['Dairy and eggs', /\b(?:milk|yogh?urt|skyr|cheese|cheddar|mozzarella|feta|parmesan|halloumi|quark|butter|cream|cr[eè]me|eggs?|pudding)\b/],
    ['Bakery', /\b(?:bread|wraps?|bagels?|rolls?|pittas?|naans?|tortillas?|loaf|muffins?|crumpets?)\b/],
    [
        'Fruit and veg',
        /\b(?:fresh|apples?|bananas?|kiwis?|oranges?|lemons?|limes?|grapes|pears?|mangos?|pineapple|melon|avocados?|\w*berries|broccoli|carrots?|cauliflower|celery|tomato(?:es)?|courgettes?|green beans|kale|leeks?|peppers?|potato(?:es)?|onions?|salad|leaves|lettuce|rocket|cabbage|spinach|cucumbers?|mushrooms?|garlic|ginger|chill(?:i|ies)|sweetcorn|peas|asparagus|aubergines?|beetroot|parsnips?|squash|sprouts|coriander|parsley|basil|mint|thyme|dill|herbs|fruit|veg)\b/,
    ],
]

export function aisleOf(name: string): Aisle {
    const n = name.toLowerCase()
    return RULES.find(([, words]) => words.test(n))?.[0] ?? 'Other'
}
