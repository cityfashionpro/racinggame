# স্নানঘাটা প্যাকার

ব্যবহারকারীর 3D ফাইল (GLB, glTF, FBX, OBJ) এক গ্রামে জোড়া দিয়ে ফোনের জন্য হালকা করে `../models/`-এ রাখে।

```
npm i three @gltf-transform/core @gltf-transform/functions @gltf-transform/extensions meshoptimizer
node pack.mjs --out ../models --simplify 0.6 --tex 1024 --cell 0.5 [--place layout.json] land.glb house.fbx mosque.obj
```

- `village.glb`: সব মডেল একসাথে, ডুপ্লিকেট বাদ, একই উপাদানের মেশ জোড়া, ত্রিভুজ কমানো, টেক্সচার ছোট, meshopt দিয়ে সংকুচিত
- `ground.bin`, `water.bin`: মাটি আর পানির উচ্চতা-জাল (সেন্টিমিটার); হাঁটা, লাফ, সাঁতার আর গ্রামবাসীদের পথ খোঁজা এটা দিয়ে চলে
- `village.json`: খেলা যা পড়ে; `objects.json`: নাম ধরে মডেলের অংশ আর তাদের জায়গা
- `--place layout.json`: `{ "house": { "pos": [x, y, z], "rotY": 0, "scale": 1 }, "spawn": [x, z] }`

## কয়েকটা মডেল জোড়া দেওয়া (`layout.json`)

প্রতিটা ফাইলের নাম (এক্সটেনশন ছাড়া) দিয়ে তার জায়গা: `pos` মিটারে, `scale` (SketchUp-এর ইঞ্চি হলে 0.0254), `rotY` রেডিয়ানে। `props`-এ রাস্তার ধারে বসানোর গাছ বা জিনিস: `spacing` (কত মিটার পরপর), `gap` (কত ভাগ জায়গা ফাঁকা), `clearings` (কয়টা লম্বা ফাঁকা জায়গা), `scale`, আর মডেলের `credit`।

```
node pack.mjs --out ../models --simplify 0.35 --tex 1024 --cell 0.5 --place layout.json tunnel_road.gltf american_road.gltf
node treepack.mjs maple/scene.gltf ../models/maple.glb --lod0 0.45 --lod1 0.06
```

`treepack.mjs` গাছকে দুই মাপে রাখে (কাছে পুরো, দূরে হালকা), পাতায় স্বচ্ছতা দেয়, মাপ মিটারে আনে।

## joepack.mjs
The visitor model (joe.glb): `node joepack.mjs scene.gltf ../models/joe.glb`. The original has no skeleton or animation, so this script lowers the triangle count (53k to 12k), shrinks the textures, and adds a simple 22-bone skeleton with weights from each point's distance to the nearest bone. `src/human.js` turns those bones to walk, run, jump and swim.
