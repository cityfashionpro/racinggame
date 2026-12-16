# নীলপুর প্যাকার

ব্যবহারকারীর 3D ফাইল (GLB, glTF, FBX, OBJ) এক গ্রামে জোড়া দিয়ে ফোনের জন্য হালকা করে `../models/`-এ রাখে।

```
npm i three @gltf-transform/core @gltf-transform/functions @gltf-transform/extensions meshoptimizer
node pack.mjs --out ../models --simplify 0.6 --tex 1024 --cell 0.5 [--place layout.json] land.glb house.fbx mosque.obj
```

- `village.glb`: সব মডেল একসাথে, ডুপ্লিকেট বাদ, একই উপাদানের মেশ জোড়া, ত্রিভুজ কমানো, টেক্সচার ছোট, meshopt দিয়ে সংকুচিত
- `ground.bin`, `water.bin`: মাটি আর পানির উচ্চতা-জাল (সেন্টিমিটার); হাঁটা, লাফ, সাঁতার আর গ্রামবাসীদের পথ খোঁজা এটা দিয়ে চলে
- `village.json`: খেলা যা পড়ে; `objects.json`: নাম ধরে মডেলের অংশ আর তাদের জায়গা
- `--place layout.json`: `{ "house": { "pos": [x, y, z], "rotY": 0, "scale": 1 }, "spawn": [x, z] }`
