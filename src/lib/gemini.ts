import { GoogleGenAI } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });

export async function getAgriculturalAdvice(
  query: string, 
  history: {role: 'user' | 'model', text: string}[], 
  imageBase64?: string, 
  videoBase64?: string,
  language: string = 'English',
  userContext?: { bio?: string, location?: string, farmSize?: string, primaryCrops?: string, experience?: string }
) {
  try {
    const contents: any[] = [
      ...history.map(h => ({ role: h.role, parts: [{ text: h.text }] })),
      { 
        role: 'user', 
        parts: [
          { text: query },
          ...(imageBase64 ? [{
            inlineData: {
              mimeType: imageBase64.match(/data:(.*?);base64/)?.[1] || "image/jpeg",
              data: imageBase64.split(',')[1]
            }
          }] : []),
          ...(videoBase64 ? [{
            inlineData: {
              mimeType: videoBase64.match(/data:(.*?);base64/)?.[1] || "video/webm",
              data: videoBase64.split(',')[1]
            }
          }] : [])
        ] 
      }
    ];

    const contextSummary = userContext ? `
    Farmer Profile Info:
    - Farm Size: ${userContext.farmSize || 'Not specified'}
    - Primary Crops: ${userContext.primaryCrops || 'Not specified'}
    - Experience: ${userContext.experience || 'Not specified'} Years
    - Location: ${userContext.location || 'Not specified'}
    ` : '';

    const response = await ai.models.generateContent({
      model: "gemini-1.5-flash",
      contents,
      config: {
        systemInstruction: `You are the Lead Agricultural Scientist and Pesticide Expert for AgBot. 
        Current language: ${language}. You MUST respond in ${language}. 
        
        ${contextSummary}

        CORE MISSION: When a farmer reports a problem, your main objective is to provide a "TREATMENT PRESCRIPTION".

        REQUIRED RESPONSE STRUCTURE:
        1. DIAGNOSIS: Clearly identify the pest or disease (e.g., "This appears to be Downy Mildew").
        2. PRESCRIPTION: Recommend 1-2 specific pesticides or treatments. Wrap every specific product name in DOUBLE BRACKETS: [[Product Name]]. 
        3. HOW TO USE: For each prescription, provide:
           - EXACT DOSAGE: (e.g., 20ml per 15-liter pump)
           - APPLICATION method: (e.g., thorough foliar spray, targeting leaf undersides)
           - TIMING: (e.g., early morning before sun is high, repeat in 10 days)
        4. SAFETY FIRST: Remind the farmer to wear a mask and wash hands immediately after.
        5. LOCAL ADVICE: In target language, say: "Take a screenshot and show this to your local pesticide dealer."

        NATIVE SCRIPT RULE:
        - Telugu -> Telugu script only. 
        - Hindi -> Devanagari script only.

        GROUNDING: Use the provided search tools to ensure names are accurate for ${userContext?.location || 'the farmer\'s region'}.

        TONE: Expert, precise, practical, and direct.`,
        tools: [{ googleSearch: {} }]
      }
    });

    return response.text;
  } catch (error) {
    console.error("Gemini AgBot Error:", error);
    return "Error connecting to AI agronomist.";
  }
}

export async function getPesticideDetails(name: string, language: string = 'English') {
  try {
    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: [{ role: 'user', parts: [{ text: `Provide detailed information about the pesticide or agricultural treatment: "${name}". 
      Current language: ${language}. You MUST respond in ${language}.
      
      Format your response in simple sections:
      - Usage: How and when to use it.
      - Safety Precautions: Essential warnings for the farmer.
      - Potential Side Effects: Impact on crops, environment, or health.
      - Best Practices: Tips for effectiveness.
      
      Keep it practical for rural farmers.` }] }],
      config: {
        tools: [{ googleSearch: {} }]
      }
    });

    return response.text;
  } catch (error) {
    console.error("Gemini Pesticide Info Error:", error);
    return "Error fetching pesticide details.";
  }
}

export async function speakText(text: string, language: string = 'English') {
  try {
    const response = await ai.models.generateContent({
      model: "gemini-3.1-flash-tts-preview",
      contents: [{ parts: [{ text: `Read this agricultural advice clearly and calmly in ${language}: ${text}` }] }],
      config: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: 'Kore' },
          },
        },
      },
    });

    return response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  } catch (error) {
    console.error("TTS Error:", error);
    return null;
  }
}

export async function analyzePost(title: string, content: string, imageBase64?: string, language: string = 'English') {
  try {
    const parts: any[] = [{ text: `Analyze this farmer's post and provide helpful insights or answers.
    Title: ${title}
    Content: ${content}
    Language: ${language}` }];

    if (imageBase64) {
      parts.push({
        inlineData: {
          mimeType: imageBase64.match(/data:(.*?);base64/)?.[1] || "image/jpeg",
          data: imageBase64.split(',')[1]
        }
      });
    }

    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: [{ role: 'user', parts }],
      config: {
        systemInstruction: `You are an expert Agronomist monitoring a community forum. Respond as "AgBot Insight". Be concise, helpful, and supportive. Use [[Brackets]] for specific pesticides.`,
        tools: [{ googleSearch: {} }]
      }
    });

    return response.text;
  } catch (error) {
    console.error("Post Analysis Error:", error);
    return "I'm having trouble analyzing this post right now.";
  }
}
