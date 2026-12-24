// Demo data. Every company here is made up.
export const PACKAGES = [
  { id: "concrete", name: "Concrete", bids: 2, target: 3 },
  { id: "steel", name: "Structural steel", bids: 1, target: 3 },
  { id: "roofing", name: "Roofing", bids: 1, target: 3 },
  { id: "electrical", name: "Electrical", bids: 0, target: 3 },
  { id: "hvac", name: "HVAC", bids: 0, target: 3 },
  { id: "plumbing", name: "Plumbing", bids: 1, target: 3 },
  { id: "drywall", name: "Drywall", bids: 1, target: 3 },
];

export const SUBS = [
  { pkg: "concrete", name: "Delta Ridge Concrete", why: "3 school jobs with you", rate: 80 },
  { pkg: "concrete", name: "Halvorsen Foundations", why: "Bid your last 2 public jobs", rate: 65 },
  { pkg: "steel", name: "Northgate Steel Works", why: "Built the Oak Park gym frame", rate: 75 },
  { pkg: "steel", name: "Ironvale Erectors", why: "Low bidder twice in 2025", rate: 60 },
  { pkg: "roofing", name: "Summit Line Roofing", why: "2 school roofs with you", rate: 70 },
  { pkg: "roofing", name: "Clearwater Roofing", why: "Fast to respond, small crews", rate: 55 },
  { pkg: "electrical", name: "Brightwell Electric", why: "4 jobs with you, all on time", rate: 85 },
  { pkg: "electrical", name: "Copperline Electrical", why: "Public work experience", rate: 60 },
  { pkg: "electrical", name: "Voss & Hale Electric", why: "Bid 5 times, won 1", rate: 50 },
  { pkg: "hvac", name: "Tradewind Mechanical", why: "Did HVAC at Cedar Middle School", rate: 75 },
  { pkg: "hvac", name: "Alder Air Systems", why: "3 jobs with you since 2023", rate: 65 },
  { pkg: "plumbing", name: "Bluepoint Plumbing", why: "2 school jobs with you", rate: 70 },
  { pkg: "plumbing", name: "Garrison Pipe & Drain", why: "Responds within a day", rate: 60 },
  { pkg: "drywall", name: "Trueline Interiors", why: "Regular on your public jobs", rate: 80 },
  { pkg: "drywall", name: "Kestrel Drywall", why: "Bid your last 3 jobs", rate: 55 },
];

export const BRIEF = [
  ["project", "Project"],
  ["schedule", "Key dates"],
  ["ownership", "Public or private"],
  ["prevailing_wage", "Prevailing wage"],
  ["stories", "Stories"],
  ["bonding", "Bonding"],
  ["exclusions", "Exclusions and special requirements"],
  ["package_notes", "Bid package notes"],
];
