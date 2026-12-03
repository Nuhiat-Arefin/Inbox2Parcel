// Demo data. Timestamps are shifted to "now" when it is loaded: see freshSeed in data.js.
(function () {
  'use strict';
  const I2P = globalThis.I2P = globalThis.I2P || {};
  I2P.ANCHOR = '2026-12-03T00:00:00Z';
  I2P.SEED = {
    product: [
      {"product_id":1,"name":"Honey","category":"pantry","options":["Pack"]},
      {"product_id":2,"name":"Ghee","category":"dairy","options":["Pack"]},
      {"product_id":3,"name":"Mango achar","category":"pickle","options":["Pack","Type"]},
      {"product_id":4,"name":"Dates","category":"dates","options":["Type","Pack"]},
      {"product_id":5,"name":"Mustard oil","category":"oil","options":["Pack"]},
      {"product_id":6,"name":"Chinigura rice","category":"grains","options":["Pack"]},
      {"product_id":7,"name":"Khejur gur","category":"sweet","options":["Type","Pack"]},
      {"product_id":8,"name":"T-shirt","category":"apparel","options":["Size","Colour"]},
      {"product_id":9,"name":"Panjabi","category":"apparel","options":["Size","Colour"]},
      {"product_id":10,"name":"Cap","category":"apparel","options":["Colour"]}
    ],
    variant: [
      {"variant_id":1,"product_id":1,"values":{"Pack":"250 g"},"price":380,"on_hand":12,"reserved":0,"reorder_level":4},
      {"variant_id":2,"product_id":1,"values":{"Pack":"500 g"},"price":700,"on_hand":0,"reserved":0,"reorder_level":4},
      {"variant_id":3,"product_id":1,"values":{"Pack":"1 kg"},"price":1200,"on_hand":8,"reserved":0,"reorder_level":4},
      {"variant_id":4,"product_id":2,"values":{"Pack":"250 g"},"price":520,"on_hand":4,"reserved":0,"reorder_level":3},
      {"variant_id":5,"product_id":2,"values":{"Pack":"500 g"},"price":980,"on_hand":6,"reserved":0,"reorder_level":3},
      {"variant_id":6,"product_id":2,"values":{"Pack":"1 kg"},"price":1900,"on_hand":2,"reserved":0,"reorder_level":3},
      {"variant_id":7,"product_id":3,"values":{"Pack":"400 g","Type":"Sweet"},"price":180,"on_hand":15,"reserved":0,"reorder_level":5},
      {"variant_id":8,"product_id":3,"values":{"Pack":"400 g","Type":"Spicy"},"price":180,"on_hand":5,"reserved":0,"reorder_level":5},
      {"variant_id":9,"product_id":3,"values":{"Pack":"400 g","Type":"Mixed"},"price":190,"on_hand":20,"reserved":0,"reorder_level":5},
      {"variant_id":10,"product_id":4,"values":{"Type":"Ajwa","Pack":"500 g"},"price":1100,"on_hand":6,"reserved":0,"reorder_level":3},
      {"variant_id":11,"product_id":4,"values":{"Type":"Medjool","Pack":"500 g"},"price":900,"on_hand":0,"reserved":0,"reorder_level":3},
      {"variant_id":12,"product_id":4,"values":{"Type":"Medjool","Pack":"1 kg"},"price":1700,"on_hand":3,"reserved":0,"reorder_level":3},
      {"variant_id":13,"product_id":4,"values":{"Type":"Mabroom","Pack":"500 g"},"price":950,"on_hand":10,"reserved":0,"reorder_level":3},
      {"variant_id":14,"product_id":5,"values":{"Pack":"1 L"},"price":350,"on_hand":25,"reserved":0,"reorder_level":5},
      {"variant_id":15,"product_id":5,"values":{"Pack":"2 L"},"price":680,"on_hand":18,"reserved":0,"reorder_level":5},
      {"variant_id":16,"product_id":5,"values":{"Pack":"5 L"},"price":1650,"on_hand":10,"reserved":0,"reorder_level":4},
      {"variant_id":17,"product_id":6,"values":{"Pack":"1 kg"},"price":160,"on_hand":30,"reserved":0,"reorder_level":8},
      {"variant_id":18,"product_id":6,"values":{"Pack":"5 kg"},"price":780,"on_hand":9,"reserved":0,"reorder_level":4},
      {"variant_id":19,"product_id":7,"values":{"Type":"Patali","Pack":"500 g"},"price":400,"on_hand":5,"reserved":0,"reorder_level":3},
      {"variant_id":20,"product_id":7,"values":{"Type":"Patali","Pack":"1 kg"},"price":780,"on_hand":4,"reserved":0,"reorder_level":3},
      {"variant_id":21,"product_id":7,"values":{"Type":"Jhola","Pack":"500 g"},"price":360,"on_hand":3,"reserved":0,"reorder_level":3},
      {"variant_id":22,"product_id":8,"values":{"Size":"S","Colour":"Black"},"price":450,"on_hand":10,"reserved":0,"reorder_level":4},
      {"variant_id":23,"product_id":8,"values":{"Size":"S","Colour":"White"},"price":450,"on_hand":12,"reserved":0,"reorder_level":4},
      {"variant_id":24,"product_id":8,"values":{"Size":"S","Colour":"Navy"},"price":450,"on_hand":8,"reserved":0,"reorder_level":4},
      {"variant_id":25,"product_id":8,"values":{"Size":"S","Colour":"Maroon"},"price":450,"on_hand":6,"reserved":0,"reorder_level":4},
      {"variant_id":26,"product_id":8,"values":{"Size":"M","Colour":"Black"},"price":450,"on_hand":9,"reserved":0,"reorder_level":4},
      {"variant_id":27,"product_id":8,"values":{"Size":"M","Colour":"White"},"price":450,"on_hand":11,"reserved":0,"reorder_level":4},
      {"variant_id":28,"product_id":8,"values":{"Size":"M","Colour":"Navy"},"price":450,"on_hand":7,"reserved":0,"reorder_level":4},
      {"variant_id":29,"product_id":8,"values":{"Size":"M","Colour":"Maroon"},"price":450,"on_hand":0,"reserved":0,"reorder_level":4},
      {"variant_id":30,"product_id":8,"values":{"Size":"L","Colour":"Black"},"price":480,"on_hand":14,"reserved":0,"reorder_level":4},
      {"variant_id":31,"product_id":8,"values":{"Size":"L","Colour":"White"},"price":480,"on_hand":15,"reserved":0,"reorder_level":4},
      {"variant_id":32,"product_id":8,"values":{"Size":"L","Colour":"Navy"},"price":480,"on_hand":12,"reserved":0,"reorder_level":4},
      {"variant_id":33,"product_id":8,"values":{"Size":"L","Colour":"Maroon"},"price":480,"on_hand":3,"reserved":0,"reorder_level":4},
      {"variant_id":34,"product_id":8,"values":{"Size":"XL","Colour":"Black"},"price":500,"on_hand":8,"reserved":0,"reorder_level":4},
      {"variant_id":35,"product_id":8,"values":{"Size":"XL","Colour":"White"},"price":500,"on_hand":9,"reserved":0,"reorder_level":4},
      {"variant_id":36,"product_id":8,"values":{"Size":"XL","Colour":"Navy"},"price":500,"on_hand":2,"reserved":0,"reorder_level":4},
      {"variant_id":37,"product_id":8,"values":{"Size":"XL","Colour":"Maroon"},"price":500,"on_hand":5,"reserved":0,"reorder_level":4},
      {"variant_id":38,"product_id":8,"values":{"Size":"XXL","Colour":"Black"},"price":550,"on_hand":4,"reserved":0,"reorder_level":4},
      {"variant_id":39,"product_id":8,"values":{"Size":"XXL","Colour":"White"},"price":550,"on_hand":6,"reserved":0,"reorder_level":4},
      {"variant_id":40,"product_id":8,"values":{"Size":"XXL","Colour":"Navy"},"price":550,"on_hand":0,"reserved":0,"reorder_level":4},
      {"variant_id":41,"product_id":8,"values":{"Size":"XXL","Colour":"Maroon"},"price":550,"on_hand":3,"reserved":0,"reorder_level":4},
      {"variant_id":42,"product_id":9,"values":{"Size":"M","Colour":"White"},"price":1600,"on_hand":6,"reserved":0,"reorder_level":3},
      {"variant_id":43,"product_id":9,"values":{"Size":"M","Colour":"Cream"},"price":1600,"on_hand":5,"reserved":0,"reorder_level":3},
      {"variant_id":44,"product_id":9,"values":{"Size":"L","Colour":"White"},"price":1700,"on_hand":8,"reserved":0,"reorder_level":3},
      {"variant_id":45,"product_id":9,"values":{"Size":"L","Colour":"Cream"},"price":1700,"on_hand":7,"reserved":0,"reorder_level":3},
      {"variant_id":46,"product_id":9,"values":{"Size":"XL","Colour":"White"},"price":1900,"on_hand":4,"reserved":0,"reorder_level":3},
      {"variant_id":47,"product_id":9,"values":{"Size":"XL","Colour":"Cream"},"price":1900,"on_hand":0,"reserved":0,"reorder_level":3},
      {"variant_id":48,"product_id":9,"values":{"Size":"XXL","Colour":"White"},"price":2200,"on_hand":3,"reserved":0,"reorder_level":3},
      {"variant_id":49,"product_id":9,"values":{"Size":"XXL","Colour":"Cream"},"price":2200,"on_hand":2,"reserved":0,"reorder_level":3},
      {"variant_id":50,"product_id":10,"values":{"Colour":"Black"},"price":350,"on_hand":14,"reserved":0,"reorder_level":5},
      {"variant_id":51,"product_id":10,"values":{"Colour":"Navy"},"price":350,"on_hand":9,"reserved":0,"reorder_level":5},
      {"variant_id":52,"product_id":10,"values":{"Colour":"Beige"},"price":350,"on_hand":2,"reserved":0,"reorder_level":5}
    ],
    delivery_zone: [
      {"zone_id":1,"name":"Inside Dhaka","charge":60},
      {"zone_id":2,"name":"Dhaka suburbs","charge":100},
      {"zone_id":3,"name":"Outside Dhaka","charge":120}
    ],
    location: [
      {"location_id":1,"zone_id":1,"district":"Dhaka","thana":"Mirpur"},
      {"location_id":2,"zone_id":1,"district":"Dhaka","thana":"Dhanmondi"},
      {"location_id":3,"zone_id":1,"district":"Dhaka","thana":"Uttara"},
      {"location_id":4,"zone_id":1,"district":"Dhaka","thana":"Mohammadpur"},
      {"location_id":5,"zone_id":1,"district":"Dhaka","thana":"Gulshan"},
      {"location_id":6,"zone_id":1,"district":"Dhaka","thana":"Badda"},
      {"location_id":7,"zone_id":1,"district":"Dhaka","thana":"Jatrabari"},
      {"location_id":8,"zone_id":2,"district":"Gazipur","thana":"Gazipur Sadar"},
      {"location_id":9,"zone_id":2,"district":"Dhaka","thana":"Savar"},
      {"location_id":10,"zone_id":2,"district":"Narayanganj","thana":"Narayanganj Sadar"},
      {"location_id":11,"zone_id":3,"district":"Chattogram","thana":"Panchlaish"},
      {"location_id":12,"zone_id":3,"district":"Sylhet","thana":"Sylhet Sadar"},
      {"location_id":13,"zone_id":3,"district":"Rajshahi","thana":"Boalia"},
      {"location_id":14,"zone_id":3,"district":"Khulna","thana":"Khalishpur"}
    ],
    channel: [
      {"channel_id":1,"name":"messenger"},
      {"channel_id":2,"name":"website"},
      {"channel_id":3,"name":"phone"}
    ],
    customer: [
      {"customer_id":1,"name":"Customer 1","phone":"01712334455","blacklisted":false,"created_at":"2026-11-28T09:12:00Z"},
      {"customer_id":2,"name":"Customer 2","phone":"01866778899","blacklisted":false,"created_at":"2026-11-29T14:40:00Z"},
      {"customer_id":3,"name":"Customer 3","phone":null,"blacklisted":false,"created_at":"2026-12-01T11:05:00Z"},
      {"customer_id":4,"name":"Customer 4","phone":"01555123456","blacklisted":true,"created_at":"2026-11-15T16:20:00Z"}
    ],
    conversation: [
      {"conversation_id":1,"customer_id":1,"channel_id":1,"last_customer_msg_at":"2026-12-02T20:40:00Z"},
      {"conversation_id":2,"customer_id":2,"channel_id":1,"last_customer_msg_at":"2026-12-02T21:50:00Z"},
      {"conversation_id":3,"customer_id":3,"channel_id":1,"last_customer_msg_at":"2026-12-02T18:30:00Z"},
      {"conversation_id":4,"customer_id":4,"channel_id":1,"last_customer_msg_at":"2026-12-01T18:00:00Z"}
    ],
    message: [
      {"message_id":1,"conversation_id":1,"sender":"customer","text":"bhai sundarban er modhu ache? 1 kg er dam koto?","sent_at":"2026-12-02T20:30:00Z"},
      {"message_id":2,"conversation_id":1,"sender":"staff","text":"ji, ache. 1 kg ৳1200. 500 gram ta ekhon stock e nai.","sent_at":"2026-12-02T20:34:00Z"},
      {"message_id":3,"conversation_id":1,"sender":"customer","text":"1 kg ta lagbe. COD hobe to?","sent_at":"2026-12-02T20:40:00Z"},
      {"message_id":4,"conversation_id":2,"sender":"customer","text":"bhai ghee 500 gram ache?","sent_at":"2026-12-02T21:50:00Z"},
      {"message_id":7,"conversation_id":3,"sender":"customer","text":"bhai black tshirt L size ache?","sent_at":"2026-12-02T18:20:00Z"},
      {"message_id":8,"conversation_id":3,"sender":"customer","text":"Dhaka te delivery koto?","sent_at":"2026-12-02T18:30:00Z"},
      {"message_id":9,"conversation_id":4,"sender":"customer","text":"mustard oil 5 liter ache? amar jonno","sent_at":"2026-12-01T17:50:00Z"},
      {"message_id":10,"conversation_id":4,"sender":"customer","text":"bhai reply den please","sent_at":"2026-12-01T18:00:00Z"}
    ],
    staff: [
      {"staff_id":1,"name":"Nusrat Jahan","role":"shop_admin"},
      {"staff_id":2,"name":"Tanvir Ahmed","role":"moderator"},
      {"staff_id":3,"name":"Sabina Akter","role":"moderator"},
      {"staff_id":4,"name":"Mizanur Rahman","role":"packer"},
      {"staff_id":5,"name":"Farhana Yasmin","role":"accountant"}
    ],
    customer_order: [],
    order_line: [],
    payment: [],
    stock_movement: []
  };
})();
