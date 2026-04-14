let wines = [];

Papa.parse("./wines.csv", {
  header: true,
  download: true,
  skipEmptyLines: true,
  complete(results) {
    wines = results.data.filter(w => w.Name && w.Retail);
  }
});

// Helper
function getAvgRating(wine) {
  try {
    const ratings = JSON.parse(wine.professional_ratings || "[]");
    if (!ratings.length) return 0;
    return ratings.reduce((sum, r) => sum + r.score, 0) / ratings.length;
  } catch { return 0; }
}

// Helper: regional grouping
function matchesLocation(wine, keyword) {
  const k = keyword.toLowerCase();
  return (
    (wine.Appellation || "").toLowerCase().includes(k) ||
    (wine.Country    || "").toLowerCase().includes(k) ||
    (wine.Producer   || "").toLowerCase().includes(k) ||
    (wine.Region     || "").toLowerCase().includes(k)
  );
}

// Algorithm: Sorting
function queryWines(intent) {
  let results = [...wines];

  if (intent.max_price) results = results.filter(w => parseFloat(w.Retail) <= intent.max_price);
  if (intent.min_price) results = results.filter(w => parseFloat(w.Retail) >= intent.min_price);
  if (intent.color)     results = results.filter(w => (w.color || "").toLowerCase() === intent.color.toLowerCase());
  if (intent.varietal)  results = results.filter(w => (w.Varietal || "").toLowerCase().includes(intent.varietal.toLowerCase()));
  if (intent.vintage)   results = results.filter(w => String(w.Vintage) === String(intent.vintage));
  if (intent.max_abv)   results = results.filter(w => parseFloat(w.ABV) <= intent.max_abv);
  if (intent.min_abv)   results = results.filter(w => parseFloat(w.ABV) >= intent.min_abv);
  if (intent.volume_ml) results = results.filter(w => parseInt(w.volume_ml) === intent.volume_ml);
  if (intent.location)  results = results.filter(w => matchesLocation(w, intent.location));
  if (intent.min_rating) results = results.filter(w => getAvgRating(w) >= intent.min_rating);

  // Gift part
  if (intent.sort_by === "value" && !intent.max_price && !intent.min_price) {
    const low  = [...results].filter(w => parseFloat(w.Retail) <= 30);
    const mid_low  = [...results].filter(w => parseFloat(w.Retail) > 30 && parseFloat(w.Retail) <= 100);
    const mid_high  = [...results].filter(w => parseFloat(w.Retail) > 100 && parseFloat(w.Retail) <= 400);
    const high = [...results].filter(w => parseFloat(w.Retail) > 400);

    function pickBest(list) {
      if (!list.length) return null;
      return list.sort((a, b) =>
        (getAvgRating(b) / parseFloat(b.Retail)) -
        (getAvgRating(a) / parseFloat(a.Retail))
      )[0];
    }

    return [pickBest(low), pickBest(mid_low),pickBest(mid_high),pickBest(high)].filter(Boolean);
  }

  // normal sort 
  if (intent.sort_by === "price_asc")   results.sort((a, b) => parseFloat(a.Retail) - parseFloat(b.Retail));
  if (intent.sort_by === "price_desc")  results.sort((a, b) => parseFloat(b.Retail) - parseFloat(a.Retail));
  if (intent.sort_by === "rating_desc") results.sort((a, b) => getAvgRating(b) - getAvgRating(a));
  if (intent.sort_by === "rating_asc")  results.sort((a, b) => getAvgRating(a) - getAvgRating(b));
  if (intent.sort_by === "abv_desc")    results.sort((a, b) => parseFloat(b.ABV) - parseFloat(a.ABV));
  if (intent.sort_by === "abv_asc")     results.sort((a, b) => parseFloat(a.ABV) - parseFloat(b.ABV));
  if (intent.sort_by === "value")       results.sort((a, b) => (getAvgRating(b) / parseFloat(b.Retail)) - (getAvgRating(a) / parseFloat(a.Retail)));

  if (!intent.sort_by) results.sort((a, b) => getAvgRating(b) - getAvgRating(a));

  return results.slice(0, 3);
}

// Output top 3 wines cards 
function renderResults(resultWines, intent) {
  const container = document.getElementById("resultsContainer");
  container.innerHTML = "";

  if (!resultWines.length) {
    container.innerHTML = `<p class="empty">No wines found.</p>`;
    return;
  }

  const isGiftNoPrice =
    intent &&
    intent.sort_by === "value" &&
    !intent.max_price &&
    !intent.min_price;

  const tierLabels = [
    "Price(under $30)",
    "Price($30–$100)",
    "Price($100–$400)",
    "Price(over $400)"
  ];

  resultWines.forEach((w, i) => {
    const card = document.createElement("div");
    card.className = "wine-card";

    card.innerHTML = `
      ${isGiftNoPrice ? `<div class="tier-label">${tierLabels[i] || ""}</div>` : ""}
      <a href="${w.reference_url || '#'}" target="_blank">
        <img src="${w.image_url || ''}" alt="${w.Name || 'Wine'}" onerror="this.style.display='none'">
      </a>
      <div class="wine-info">
        <a class="wine-name" href="${w.reference_url || '#'}" target="_blank">
          ${w.Name || "Unnamed Wine"}
        </a>
      </div>
    `;

    container.appendChild(card);
  });
}

// Use LLM to process voice
const voiceBtn = document.getElementById("voiceBtn");
const questionText = document.getElementById("questionText");
const answerText = document.getElementById("answerText");
let recognition = null;
let isListening = false;

voiceBtn.addEventListener("click", () => {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    answerText.textContent = "Your browser does not support voice recognition.";
    return;
  }
  if (!recognition) {
    recognition = new SpeechRecognition();
    recognition.lang = "en-US";
    recognition.interimResults = false;
    recognition.onresult = async (event) => {
  const transcript = event.results[0][0].transcript;
  questionText.textContent = transcript;
  answerText.textContent = "Processing...";

  try {
    const intent = await extractIntentWithGroq(transcript);
    console.log("Groq intent:", intent);
    if (!intent.is_wine_question) {
  answerText.textContent = "I can only answer wine questions. Try asking about price, region, or gifts!";
  document.getElementById("resultsContainer").innerHTML = "";
  return;
}
    const results = queryWines(intent);

    answerText.textContent = results.length
  ? `Here are the top ${results.length} wines matching your request.`
  : "Sorry, no wines found matching your criteria.";
    renderResults(results, intent);
  } catch (error) {
    console.error(error);
    answerText.textContent = "Sorry, I could not understand that request.";
    document.getElementById("resultsContainer").innerHTML = "";
  }
};
    recognition.onend = () => {
      isListening = false;
      voiceBtn.textContent = "Start speaking";
      recognition = null; 
    };
  }
  if (!isListening) {
    recognition.start();
    isListening = true;
    voiceBtn.textContent = "Stop";
  } else {
    recognition.stop();
  }
});
//

async function extractIntentWithGroq(question) {
  const API_KEY = document.getElementById("apiKeyInput").value.trim();
  if (!API_KEY) throw new Error("Please enter your Groq API key first.");

  const prompt = `
You are a wine query parser.
Return ONLY valid JSON.
Do not add explanations.
Do not add markdown.
Do not add \`\`\`json.

Schema:
{
  "max_price": number or null,
  "min_price": number or null,
  "min_rating": number or null,
  "min_abv": number or null,
  "max_abv": number or null,
  "color": "red" or "white" or "sparkling" or null,
  "location": string or null,
  "varietal": string or null,
  "vintage": number or null,
  "volume_ml": number or null,
  "sort_by": "price_asc" or "price_desc" or "rating_desc" or "value" or "abv_desc" or "abv_asc" or null,
  "is_wine_question": true or false
}

Examples:
"best rated wines under $50" -> {"max_price":50,"min_price":null,"min_rating":null,"min_abv":null,"max_abv":null,"color":null,"location":null,"varietal":null,"vintage":null,"volume_ml":null,"sort_by":"rating_desc","is_wine_question":true}
"wines from California" -> {"max_price":null,"min_price":null,"min_rating":null,"min_abv":null,"max_abv":null,"color":null,"location":"California","varietal":null,"vintage":null,"volume_ml":null,"sort_by":"rating_desc","is_wine_question":true}
"cheap white wine" -> {"max_price":null,"min_price":null,"min_rating":null,"min_abv":null,"max_abv":null,"color":"white","location":null,"varietal":null,"vintage":null,"volume_ml":null,"sort_by":"price_asc","is_wine_question":true}
"good housewarming gift" -> {"max_price":null,"min_price":null,"min_rating":null,"min_abv":null,"max_abv":null,"color":null,"location":null,"varietal":null,"vintage":null,"volume_ml":null,"sort_by":"value","is_wine_question":true}
"most expensive bottle" -> {"max_price":null,"min_price":null,"min_rating":null,"min_abv":null,"max_abv":null,"color":null,"location":null,"varietal":null,"vintage":null,"volume_ml":null,"sort_by":"price_desc","is_wine_question":true}
"Give me the most expensive one" -> {"max_price":null,"min_price":null,"min_rating":null,"min_abv":null,"max_abv":null,"color":null,"location":null,"varietal":null,"vintage":null,"volume_ml":null,"sort_by":"price_desc","is_wine_question":true}

User question: "${question}"
`;

  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${API_KEY}`
    },
    body: JSON.stringify({
      model: "llama-3.3-70b-versatile",
      messages: [
        {
          role: "system",
          content: "You output JSON only."
        },
        {
          role: "user",
          content: prompt
        }
      ],
      temperature: 0
    })
  });

  const data = await res.json();
  console.log("Groq response:", data);

  if (!res.ok) {
    throw new Error(data.error?.message || `Groq error: ${res.status}`);
  }

  const content = data.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error("Groq returned no content.");
  }

  const text = content.trim().replace(/```json|```/g, "");
  console.log("Groq text:", text);

  try {
    return JSON.parse(text);
  } catch (e) {
    throw new Error(`Model did not return valid JSON. Raw output: ${text}`);
  }
}


