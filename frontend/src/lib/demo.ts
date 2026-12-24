/** A shop item that nearly matches two pairs of jeans in the demo wardrobe. */
export const DEMO_SHOP_ITEM = {
  image_url: 'https://res.cloudinary.com/drrrhwjkk/image/upload/v1798109666/charis/wardrobe/g1cihuyngv6qphmuitab.jpg',
  name: 'Dark wash jeans',
  category: 'bottom',
  color: '#212a36',
  formality_level: 2,
  price: 89,
};

/** A finished look, shown with the consent of the person in it. */
export const DEMO_LOOK = {
  image_url: 'https://res.cloudinary.com/drrrhwjkk/image/upload/v1798111956/charis/wardrobe/wjvybk9ptksx8ndqdpj0.jpg',
  pieces: 'White cotton shirt and black wide-leg trousers',
};

/** What the buy-or-skip check says about DEMO_SHOP_ITEM in the demo wardrobe. */
export const DEMO_CHECK = {
  reasons: [
    'You already own 2 very similar pieces, starting with your Dark straight jeans.',
    'It makes 5 complete outfits with clothes you already own.',
    'You wear pieces like this about 31 times a year, so year one works out at 2.85 per wear.',
  ],
  owned: [
    {
      name: 'Dark straight jeans',
      image_url: 'https://res.cloudinary.com/drrrhwjkk/image/upload/v1798109663/charis/wardrobe/ptvubrt7ovrcnejse0vq.jpg',
    },
    {
      name: 'Navy slim jeans',
      image_url: 'https://res.cloudinary.com/drrrhwjkk/image/upload/v1798109666/charis/wardrobe/okb1ixig7ibunfq6e8wb.jpg',
    },
  ],
};
