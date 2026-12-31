import mongoose from "mongoose";

import connectDB from "../config/database.js";
import Category from "../modules/catalog/models/category.model.js";
import ListingAttributeMaster from "../modules/catalog/models/listingAttributeMaster.model.js";

const isDryRun = process.argv.includes("--dry-run");

const COLOR_ATTRIBUTE_KEYS = new Set(["exteriorColor", "interiorColor"]);

const colorHexByLabel = {
  Beige: "#d6b98c",
  Black: "#0f172a",
  Blue: "#2563eb",
  Bronze: "#b45309",
  Brown: "#7c2d12",
  Burgundy: "#7f1d1d",
  Camel: "#c19a6b",
  Champagne: "#e8d5a2",
  Charcoal: "#374151",
  Chrome: "#cbd5e1",
  "Carbon Black": "#111827",
  "Carbon Grey": "#4b5563",
  Cognac: "#9a3412",
  Copper: "#b45309",
  Cream: "#f5f0dc",
  Cyan: "#0891b2",
  "Dark Blue": "#1e3a8a",
  "Dark Brown": "#451a03",
  "Dark Green": "#166534",
  "Dark Grey": "#64748b",
  Gold: "#ca8a04",
  Green: "#16a34a",
  Grey: "#6b7280",
  Ivory: "#fffff0",
  Khaki: "#a3a380",
  "Light Brown": "#a16207",
  "Light Grey": "#d1d5db",
  Maroon: "#800000",
  "Matte Black": "#111111",
  "Matte Grey": "#71717a",
  "Metallic Blue": "#1d4ed8",
  "Metallic Grey": "#737373",
  "Metallic Red": "#b91c1c",
  Mocha: "#6f4e37",
  "Navy Blue": "#1e3a8a",
  Oak: "#b8860b",
  "Off White": "#fafaf0",
  Olive: "#708238",
  "Olive Green": "#556b2f",
  Orange: "#ea580c",
  Other: "#9ca3af",
  "Pearl White": "#f8fafc",
  Pink: "#ec4899",
  Purple: "#7c3aed",
  "Racing Blue": "#1d4ed8",
  "Racing Green": "#14532d",
  "Racing Red": "#dc2626",
  Red: "#dc2626",
  "Saddle Brown": "#8b4513",
  Sand: "#c2b280",
  Silver: "#94a3b8",
  Tan: "#d2b48c",
  Titanium: "#878681",
  "Two-Tone": "#64748b",
  Walnut: "#5c4033",
  White: "#ffffff",
  "Wood Finish": "#8b5a2b",
  Yellow: "#facc15",
};

const colorOptions = [
  "Black",
  "White",
  "Silver",
  "Grey",
  "Blue",
  "Red",
  "Green",
  "Yellow",
  "Orange",
  "Brown",
  "Beige",
  "Gold",
  "Bronze",
  "Purple",
  "Pink",
  "Burgundy",
  "Champagne",
  "Ivory",
  "Pearl White",
  "Matte Black",
  "Matte Grey",
  "Dark Blue",
  "Dark Green",
  "Maroon",
  "Two-Tone",
  "Other",
];

const ownerOptions = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10+"];
const serviceHistoryOptions = ["Full", "Partial", "None"];
const accidentHistoryOptions = ["No Accident", "Minor", "Major"];
const warrantyOptions = ["Manufacturer", "Dealer", "Extended", "None"];
const keyOptions = ["1", "2", "3+"];
const utilityColorOptions = [
  { label: "White", value: "#ffffff" },
  { label: "Black", value: "#0f172a" },
  { label: "Dark Grey", value: "#64748b" },
  { label: "Silver", value: "#94a3b8" },
  { label: "Navy Blue", value: "#1e3a8a" },
  { label: "Blue", value: "#2563eb" },
  { label: "Cyan", value: "#0891b2" },
  { label: "Red", value: "#dc2626" },
  { label: "Brown", value: "#7c2d12" },
  { label: "Green", value: "#16a34a" },
  { label: "Dark Green", value: "#166534" },
  { label: "Gold", value: "#ca8a04" },
  { label: "Yellow", value: "#facc15" },
  { label: "Orange", value: "#ea580c" },
  { label: "Purple", value: "#7c3aed" },
];

const seedGroups = [
  {
    categoryNames: ["Cars"],
    attributes: [
      { key: "fuelType", label: "Fuel Type", isRequired: true, options: ["Petrol", "Diesel", "Hybrid", "Plug-in Hybrid", "Electric"] },
      { key: "transmission", label: "Transmission", isRequired: true, options: ["Automatic", "Manual", "CVT", "DCT"] },
      { key: "exteriorColor", label: "Exterior Colour", isRequired: true, options: colorOptions },
      { key: "interiorColor", label: "Interior Colour", options: ["Black", "Charcoal", "Grey", "Light Grey", "White", "Ivory", "Cream", "Beige", "Sand", "Tan", "Brown", "Dark Brown", "Mocha", "Cognac", "Camel", "Saddle Brown", "Burgundy", "Red", "Blue", "Navy Blue", "Green", "Olive", "Orange", "Yellow", "Purple", "Pink", "Two-Tone", "Other"] },
      { key: "seatUpholstery", label: "Seat Upholstery", options: ["Fabric", "Premium Fabric", "Leather", "Premium Leather", "Nappa Leather", "Semi-Aniline Leather", "Synthetic Leather", "Alcantara", "Suede", "Vinyl", "Cloth", "Mixed Material", "Other"] },
      { key: "driveType", label: "Drive Type", options: ["FWD", "RWD", "AWD", "4WD"] },
      { key: "engineType", label: "Engine Type", options: ["Inline/Straight", "V-type", "Flat/Boxer", "Rotary", "W-type", "Other"] },
      { key: "numberOfCylinders", label: "Number of Cylinders", options: ["2", "3", "4", "5", "6", "8", "10", "12", "16"] },
      { key: "doors", label: "Doors", options: ["2", "4"] },
      { key: "seats", label: "Seating Capacity", isRequired: true, options: ["2", "3", "4", "5", "6", "7", "8"] },
      { key: "steeringSide", label: "Steering Side", options: [{ label: "Left", value: "left" }, { label: "Right", value: "right" }] },
      { key: "vehicleClass", label: "Vehicle Class", options: ["Economy", "Compact", "Mid-Size", "Full-Size", "Luxury", "Sports", "Supercar", "Muscle", "Classic"] },
      { key: "previousOwners", label: "Number of Previous Owners", options: ["single", "multiple"] },
      { key: "serviceHistory", label: "Service History", options: serviceHistoryOptions },
      { key: "accidentHistory", label: "Accident History", options: accidentHistoryOptions },
      { key: "warranty", label: "Warranty", options: warrantyOptions },
      { key: "numberOfKeys", label: "Number of Keys", options: keyOptions },
      { key: "originalPaintCondition", label: "Original Paint", options: ["Yes", "Partial", "No"] },
      { key: "comfort", label: "Comfort Features", inputType: "multi_select", options: ["Air Conditioning", "Automatic Climate Control", "Rear Air Conditioning", "Leather Seats", "Fabric Seats", "Power Seats", "Heated Seats", "Ventilated Seats", "Memory Seats", "Keyless Entry", "Push Button Start", "Remote Engine Start", "Power Windows", "Power Door Locks", "Power Tailgate", "Sunroof", "Panoramic Sunroof", "Cruise Control", "Adaptive Cruise Control", "Steering Wheel Controls", "Wireless Charger", "Navigation System", "Apple CarPlay", "Android Auto", "Bluetooth", "Touchscreen Display", "Digital Instrument Cluster", "Premium Sound System", "Rear Seat Entertainment", "Head-Up Display"] },
      { key: "safety", label: "Safety Features", inputType: "multi_select", options: ["ABS (Anti-lock Braking System)", "Airbags", "Electronic Stability Control (ESC)", "Traction Control", "Hill Start Assist", "Hill Descent Control", "Rear Parking Sensors", "Front Parking Sensors", "360 Camera", "Reverse Camera", "Blind Spot Monitoring", "Lane Departure Warning", "Lane Keeping Assist", "Forward Collision Warning", "Automatic Emergency Braking", "Adaptive Cruise Control", "Traffic Sign Recognition", "Driver Attention Monitor", "Tire Pressure Monitoring System (TPMS)", "ISOFIX Child Seat Anchors"] },
      { key: "exterior", label: "Exterior Features", inputType: "multi_select", options: ["Alloy Wheels", "LED Headlights", "LED Daytime Running Lights", "Fog Lights", "Automatic Headlights", "Power Folding Mirrors", "Roof Rails", "Rear Spoiler", "Tinted Windows", "Tow Hitch"] },
      { key: "performance", label: "Performance Features", inputType: "multi_select", options: ["Turbocharged Engine", "Supercharged Engine", "Hybrid", "Plug-in Hybrid", "Electric Vehicle", "All-Wheel Drive (AWD)", "Four-Wheel Drive (4WD)", "Rear-Wheel Drive (RWD)", "Front-Wheel Drive (FWD)", "Air Suspension", "Drive Mode Selector", "Paddle Shifters"] },
    ],
  },
  {
    categoryNames: ["Motorcycles", "Motorcycle", "Motercycle", "Motercycles"],
    attributes: [
      { key: "exteriorColor", label: "Exterior Colour", isRequired: true, options: [...colorOptions, "Khaki", "Olive Green", "Titanium", "Chrome", "Carbon Black", "Carbon Grey", "Metallic Blue", "Metallic Grey", "Metallic Red", "Racing Blue", "Racing Green", "Racing Red"] },
      { key: "engineType", label: "Engine Type", options: ["Single Cylinder", "Twin Cylinder", "Triple Cylinder", "Inline-4", "V-Twin", "Boxer", "Electric"] },
      { key: "fuelType", label: "Fuel Type", isRequired: true, options: ["Petrol", "Electric"] },
      { key: "coolingSystem", label: "Cooling System", options: [{ label: "Air Cooled", value: "air-cooled" }, { label: "Liquid Cooled", value: "liquid-cooled" }, { label: "Oil Cooled", value: "oil-cooled" }] },
      { key: "transmission", label: "Transmission", isRequired: true, options: ["Manual", "Automatic", "Semi-Automatic", "CVT"] },
      { key: "driveType", label: "Drive Type", isRequired: true, options: ["Chain", "Belt", "Shaft"] },
      { key: "previousOwners", label: "Number of Owners", options: ownerOptions },
      { key: "serviceHistory", label: "Service History", options: [{ label: "Full Service History", value: "full" }, { label: "Partial Service History", value: "partial" }, { label: "No Service History", value: "none" }] },
      { key: "accidentHistory", label: "Accident History", options: [{ label: "No Accident", value: "no-accident" }, { label: "Minor Damage", value: "minor" }, { label: "Major Damage", value: "major" }] },
      { key: "numberOfKeys", label: "Number of Keys", options: keyOptions },
      { key: "features", label: "Features", inputType: "multi_select", options: ["ABS (Anti-lock Braking System)", "Adjustable Brake Lever", "Adjustable Clutch Lever", "Adjustable Suspension", "Adjustable Windshield", "Alarm System", "Alloy Wheels", "Bluetooth Connectivity", "Center Stand", "Cornering ABS", "Crash Bars", "Cruise Control", "Daytime Running Lights (DRL)", "Digital Instrument Cluster", "Dual Channel ABS", "Electric Start", "Engine Guard", "Engine Immobilizer", "Fog Lights", "GPS Navigation", "Hand Guards", "Hazard Lights", "Heated Grips", "Heated Seat", "Hill Hold Control", "Keyless Ignition", "LED Headlights", "LED Indicators", "LED Tail Light", "Mobile App Connectivity", "Navigation System", "Panniers", "Parking Brake", "Power Modes", "Quick Shifter", "Rear Carrier", "Reverse Gear", "Ride-by-Wire", "Riding Modes", "Saddle Bags", "Side Stand Engine Cut-off", "Slipper Clutch", "Smart Key", "Spoke Wheels", "Steering Damper", "Tank Pad", "Tank Protector", "Top Box", "Top Case", "Touchscreen Display", "Traction Control", "TPMS (Tyre Pressure Monitoring System)", "Tubeless Tyres", "USB Charging Port", "Wheelie Control", "Windshield", "Wireless Phone Charging"] },
    ],
  },
  {
    categoryNames: ["Commercial Vehicles", "Commercial Vehicle"],
    attributes: [
      { key: "vehicleType", label: "Vehicle Type", isRequired: true, options: ["Ambulance", "Bus", "Cargo Van", "Car Carrier", "Car Transporter", "Chassis Cab", "Container Truck", "Crew Bus", "Delivery Van", "Flatbed Truck", "Food Truck", "Mini Bus", "Mini Truck", "Panel Van", "Pickup Truck", "Prime Mover", "Refrigerated Truck", "Recovery Truck", "School Bus", "Water Tanker Truck"] },
      { key: "fuelType", label: "Fuel Type", isRequired: true, options: ["Diesel", "Petrol", "Electric", "Hybrid", "CNG", "LNG"] },
      { key: "transmission", label: "Transmission", isRequired: true, options: ["Manual", "Automatic", "Automated Manual (AMT)", "Semi-Automatic"] },
      { key: "exteriorColor", label: "Exterior Colour", options: utilityColorOptions },
      { key: "driveConfiguration", label: "Drive Type", isRequired: true, options: ["4x2", "4x4", "6x2", "6x4", "6x6", "8x4", "8x6", "8x8"] },
      { key: "emissionStandard", label: "Emission Standard", options: ["Euro 3", "Euro 4", "Euro 5", "Euro 6"] },
      { key: "previousOwners", label: "Number of Owners", options: ["single", "multiple"] },
      { key: "warranty", label: "Warranty", options: warrantyOptions },
      { key: "serviceHistory", label: "Service History", options: serviceHistoryOptions },
      { key: "accidentHistory", label: "Accident History", options: accidentHistoryOptions },
      { key: "numberOfKeys", label: "Number of Keys", options: keyOptions },
      { key: "features", label: "Features", inputType: "multi_select", options: ["360 Camera", "ABS (Anti-lock Braking System)", "Adaptive Cruise Control", "Adjustable Air Suspension", "Adjustable Driver Seat", "Air Conditioning", "Air Suspension Seat", "Airbags", "Alarm System", "Android Auto", "Apple CarPlay", "Automatic Climate Control", "Blind Spot Monitoring", "Bluetooth Connectivity", "Cargo Partition", "Central Locking", "Cruise Control", "Dash Camera", "Daytime Running Lights (DRL)", "Differential Lock", "Digital Instrument Cluster", "Driver Fatigue Alert", "Dual Airbags", "Electric Mirrors", "Electric Parking Brake", "Electric Windows", "Emergency Brake Assist", "Engine Brake", "Fire Extinguisher", "Fog Lights", "Forward Collision Warning", "GPS Navigation", "Hands-Free Calling", "Heated Mirrors", "Hill Start Assist", "Hydraulic Liftgate", "Keyless Entry", "Lane Departure Warning", "LED Headlights", "LED Tail Lights", "Load Securing Hooks", "Mobile App Connectivity", "Multi-Function Steering Wheel", "Parking Sensors", "Power Steering", "Power Tail Lift", "PTO (Power Take-Off)", "Push Button Start", "Rear Air Conditioning", "Rear Camera", "Remote Central Locking", "Roof Rack", "Side Steps", "Sleeper Cabin", "Smart Key", "Spare Wheel", "Speed Limiter", "Stability Control", "Start/Stop System", "Sun Visor", "Suspension Seat", "Touchscreen Display", "Traction Control", "Trailer Brake System", "Trailer Hitch", "Tyre Pressure Monitoring System (TPMS)", "USB Charging Port", "Walkthrough Cab", "Wheel Covers", "Wireless Phone Charging"] },
    ],
  },
  {
    categoryNames: ["Heavy Equipment", "Heavy Equipments"],
    attributes: [
      { key: "exteriorColor", label: "Exterior Colour", options: utilityColorOptions },
      { key: "fuelType", label: "Fuel Type", isRequired: true, options: ["Diesel", "Electric", "Hybrid", "Petrol"] },
      { key: "transmission", label: "Transmission", isRequired: true, options: ["Manual", "Automatic", "Hydrostatic", "Powershift"] },
      { key: "driveType", label: "Drive Type", isRequired: true, options: ["2WD", "4WD", "Tracked", "Wheeled"] },
      { key: "emissionStandard", label: "Emission Standard", options: ["Tier 3", "Tier 4", "Tier 5", "Stage V"] },
      { key: "numberOfOwners", label: "Number of Owners", options: ownerOptions },
      { key: "serviceHistory", label: "Service History", options: serviceHistoryOptions },
      { key: "features", label: "Features", inputType: "multi_select", options: ["360 Camera", "Air Conditioning", "Air Suspension Seat", "Auto Greasing System", "Automatic Transmission", "Auxiliary Hydraulics", "Backup Alarm", "Backup Camera", "Bluetooth", "Boom Suspension", "Cabin Heater", "Climate Control", "Cruise Control", "Digital Display", "Differential Lock", "Emergency Stop", "Engine Pre-Heater", "Fire Suppression System", "FOPS Certified Cabin", "GPS Tracking", "Grade Control System", "Hammer Piping", "Hydraulic Coupler", "Hydraulic Quick Hitch", "Joystick Controls", "Keyless Start", "LED Work Lights", "Load Moment Indicator (LMI)", "Load Monitoring System", "Noise Insulated Cabin", "Object Detection System", "Operator Presence System", "Power Steering", "Rear View Camera", "Reversing Camera", "ROPS Certified Cabin", "Rotating Beacon", "Seat Belt Indicator", "Suspension Seat", "Telematics", "Tilt Rotator Ready", "Touchscreen Display", "Travel Alarm", "Two-Speed Travel", "USB Charging Port", "Work Lights"] },
    ],
  },
  {
    categoryNames: ["Special Numbers", "Special Number", "Special plate numbers"],
    attributes: [
      { key: "plateCategory", label: "Plate Category", isRequired: true, options: ["Regular", "Premium", "VIP", "Exclusive", "Special Edition"] },
      { key: "numberPattern", label: "Number Pattern", isRequired: true, options: ["Sequential", "Repeated Digits", "Mirror Number", "Palindrome", "Lucky Number", "Round Number", "Ascending", "Descending", "Mixed Pattern", "Custom Pattern"] },
      { key: "numberOfDigits", label: "Number of Digits", isRequired: true, options: ["1 Digit", "2 Digits", "3 Digits", "4 Digits", "5 Digits", "6 Digits", "7 Digits", "8 Digits", "9+ Digits"] },
      { key: "features", label: "Features", inputType: "multi_select", options: ["Easy to Remember", "Exclusive Number", "Highly Sought After", "Mirror Number", "Premium Number", "Rare Number", "Repeated Digits", "Reserved Number", "Sequential Number", "Single Digit", "Special Number", "Unique Number", "VIP Number"] },
    ],
  },
  {
    categoryNames: ["Buggies", "Buggy"],
    attributes: [
      { key: "mileageMetric", label: "Mileage Metric", options: [{ label: "KM", value: "km" }, { label: "Engine Hours", value: "engine-hours" }] },
      { key: "exteriorColor", label: "Exterior Colour", isRequired: true, options: utilityColorOptions },
      { key: "interiorColor", label: "Interior Colour", options: ["Beige", "Black", "Blue", "Brown", "Burgundy", "Cream", "Grey", "Orange", "Red", "Tan", "White"] },
      { key: "engineType", label: "Engine Type", options: ["2-Stroke", "4-Stroke", "Electric"] },
      { key: "transmission", label: "Transmission", isRequired: true, options: ["Automatic", "CVT", "Manual", "Semi-Automatic"] },
      { key: "driveType", label: "Drive Type", isRequired: true, options: ["2WD", "4WD", "AWD", "Selectable 2WD / 4WD"] },
      { key: "fuelType", label: "Fuel Type", isRequired: true, options: ["Diesel", "Electric", "Hybrid", "Petrol"] },
      { key: "seatingCapacity", label: "Seating Capacity", isRequired: true, options: ["1 Seater", "2 Seater", "3 Seater", "4 Seater", "5 Seater", "6 Seater"] },
      { key: "features", label: "Features", inputType: "multi_select", options: ["12V Power Outlet", "Adjustable Steering Wheel", "Alloy Wheels", "Bluetooth", "Cargo Bed", "Cup Holders", "Digital Display", "Differential Lock", "Door Nets", "Electric Power Steering (EPS)", "Foldable Windshield", "Front Winch", "GPS Navigation", "Half Doors", "Hard Roof", "Hard Doors", "Heated Seats", "LED Headlights", "Mud Guards", "Passenger Grab Handles", "Rear Cargo Rack", "Rear View Mirror", "Reverse Camera", "Roof Rack", "Roll Cage", "Seat Belts", "Skid Plates", "Soft Doors", "Soft Roof", "Sound System", "Spare Wheel", "Speed Limiter", "Sport Mode", "Storage Box", "Tow Hitch", "USB Charging Port", "Windshield"] },
    ],
  },
  {
    categoryNames: ["Caravans", "Caravan", "Carvaan"],
    attributes: [
      { key: "exteriorColor", label: "Exterior Colour", isRequired: true, options: utilityColorOptions },
      { key: "interiorColor", label: "Interior Colour", options: ["Beige", "Black", "Blue", "Brown", "Charcoal", "Cream", "Dark Brown", "Dark Grey", "Grey", "Ivory", "Light Brown", "Light Grey", "Oak", "Off White", "Tan", "Walnut", "White", "Wood Finish"] },
      { key: "sleepingCapacity", label: "Sleeping Capacity", isRequired: true, options: ["1 Berth", "2 Berth", "3 Berth", "4 Berth", "5 Berth", "6 Berth", "7 Berth", "8 Berth", "9 Berth", "10+ Berth"] },
      { key: "seatingCapacity", label: "Seating Capacity", options: ["2 Seater", "3 Seater", "4 Seater", "5 Seater", "6 Seater", "7 Seater", "8 Seater", "9 Seater", "10+ Seater"] },
      { key: "numberOfAxles", label: "Number of Axles", isRequired: true, options: ["1", "2", "3"] },
      { key: "slideOuts", label: "Slide-Outs", options: ["0", "1", "2", "3", "4"] },
      { key: "features", label: "Features", inputType: "multi_select", options: ["Air Conditioner", "Awning", "Bathroom", "Battery Charger", "Bluetooth Audio", "Cassette Toilet", "Central Locking", "Dining Table", "Double Bed", "Electric Brakes", "Electric Stabilizer", "External BBQ Point", "External Shower", "External Storage", "Fire Extinguisher", "Fly Screens", "Fresh Water Tank", "Gas Cooker", "Gas Oven", "Generator Ready", "Grey Water Tank", "Heating System", "Hot Water System", "Kitchen Sink", "LED Interior Lights", "Microwave", "Mosquito Screens", "Outdoor Lighting", "Power Awning", "Refrigerator", "Roof Hatch", "Satellite Ready", "Shower", "Solar Panels", "Spare Wheel", "Stabilizer Legs", "Stereo System", "TV", "TV Antenna", "USB Charging Ports", "Wardrobe", "Waste Water Tank", "Water Heater", "Wi-Fi Ready", "Window Blinds"] },
    ],
  },
];

const normalizeLookupValue = (value = "") =>
  String(value).trim().toLowerCase().replace(/\s+/g, " ");

const findCategory = async (categoryNames) => {
  const categories = await Category.find({
    isDeleted: false,
    name: { $in: categoryNames },
  }).select("name");

  if (categories.length) {
    return categories[0];
  }

  const fallbackCategories = await Category.find({
    isDeleted: false,
  }).select("name");
  const names = new Set(categoryNames.map(normalizeLookupValue));

  return fallbackCategories.find((category) =>
    names.has(normalizeLookupValue(category.name)),
  );
};

const normalizeHexColor = (value = "") => {
  const raw = String(value).trim();
  const withoutHash = raw.startsWith("#") ? raw.slice(1) : raw;

  if (!/^([0-9a-f]{3}|[0-9a-f]{6})$/i.test(withoutHash)) return "";

  const fullHex =
    withoutHash.length === 3
      ? withoutHash
          .split("")
          .map((char) => `${char}${char}`)
          .join("")
      : withoutHash;

  return `#${fullHex.toLowerCase()}`;
};

const normalizeOptions = (options = [], attributeKey = "") =>
  options.map((option) => {
    const isColorAttribute = COLOR_ATTRIBUTE_KEYS.has(attributeKey);

    if (typeof option === "object" && option !== null) {
      const label = String(option.label || "").trim();
      return {
        value: isColorAttribute
          ? normalizeHexColor(option.value || colorHexByLabel[label])
          : label,
        label,
        isActive: true,
      };
    }

    const label = String(option).trim();

    return {
      value: isColorAttribute ? normalizeHexColor(colorHexByLabel[label]) : label,
      label,
      isActive: true,
    };
  });

const seedAttribute = async ({ category, attribute }) => {
  const options = normalizeOptions(attribute.options || [], attribute.key);
  const activeValues = options.map((option) => option.value);

  const existing = await ListingAttributeMaster.findOne({
    categoryId: category._id,
    key: attribute.key,
  }).lean();

  const existingOptions = existing?.options || [];
  const missingExistingOptions = existingOptions
    .filter((option) => !activeValues.includes(option.value))
    .map((option) => ({
      value: option.value,
      label: option.label,
      isActive: false,
    }));

  await ListingAttributeMaster.updateOne(
    {
      categoryId: category._id,
      key: attribute.key,
    },
    {
      $set: {
        categoryId: category._id,
        key: attribute.key,
        label: attribute.label,
        inputType: attribute.inputType || "select",
        isRequired: Boolean(attribute.isRequired),
        showInCreateListing: true,
        isActive: true,
        options: [...options, ...missingExistingOptions],
      },
    },
    {
      upsert: true,
      runValidators: true,
      setDefaultsOnInsert: true,
    },
  );

  return 1;
};

const seedListingAttributeMasters = async () => {
  if (!isDryRun) {
    await connectDB();
  }

  let totalAttributes = 0;
  const summary = [];

  for (const group of seedGroups) {
    const category = isDryRun
      ? { _id: "dry-run", name: group.categoryNames[0] }
      : await findCategory(group.categoryNames);

    if (!category) {
      summary.push({
        category: group.categoryNames[0],
        status: "skipped",
        attributes: group.attributes.length,
      });
      continue;
    }

    if (!isDryRun) {
      for (const attribute of group.attributes) {
        totalAttributes += await seedAttribute({ category, attribute });
      }
    } else {
      totalAttributes += group.attributes.length;
    }

    summary.push({
      category: category.name,
      status: "ready",
      attributes: group.attributes.length,
    });
  }

  console.table(summary);
  console.log(
    `[seedListingAttributeMasters] ${isDryRun ? "Dry run OK" : "Seed complete"}: ${totalAttributes} listing attributes processed`,
  );
};

seedListingAttributeMasters()
  .catch((error) => {
    console.error("[seedListingAttributeMasters] Seed failed", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  });
