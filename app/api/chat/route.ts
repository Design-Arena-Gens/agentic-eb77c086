import { NextRequest, NextResponse } from 'next/server';
import { google } from 'googleapis';
import OpenAI from 'openai';

let openai: OpenAI | null = null;

function getOpenAIClient() {
  if (!openai && process.env.OPENROUTER_API_KEY) {
    openai = new OpenAI({
      baseURL: 'https://openrouter.ai/api/v1',
      apiKey: process.env.OPENROUTER_API_KEY,
    });
  }
  return openai;
}

async function getGoogleSheetsData() {
  try {
    const auth = new google.auth.GoogleAuth({
      credentials: {
        client_email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
        private_key: process.env.GOOGLE_PRIVATE_KEY?.replace(/\\n/g, '\n'),
      },
      scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly'],
    });

    const sheets = google.sheets({ version: 'v4', auth });
    const response = await sheets.spreadsheets.values.get({
      spreadsheetId: process.env.GOOGLE_SHEETS_ID,
      range: 'Sheet1!A:B',
    });

    return response.data.values || [];
  } catch (error) {
    console.error('Error fetching Google Sheets data:', error);
    return [];
  }
}

function searchInData(data: string[][], query: string): string | null {
  const lowerQuery = query.toLowerCase();

  for (const row of data) {
    if (row[0] && row[0].toLowerCase().includes(lowerQuery)) {
      return row[1] || 'No answer available for this question.';
    }
  }

  // Try partial matches
  for (const row of data) {
    const question = row[0]?.toLowerCase() || '';
    const queryWords = lowerQuery.split(' ').filter(w => w.length > 3);

    if (queryWords.some(word => question.includes(word))) {
      return row[1] || 'No answer available for this question.';
    }
  }

  return null;
}

async function getOpenRouterResponse(message: string): Promise<string> {
  const client = getOpenAIClient();

  if (!client) {
    return 'OpenRouter API is not configured. Please set OPENROUTER_API_KEY environment variable.';
  }

  try {
    const completion = await client.chat.completions.create({
      model: 'openai/gpt-3.5-turbo',
      messages: [
        {
          role: 'system',
          content: 'You are a helpful assistant. Provide clear and concise answers.',
        },
        {
          role: 'user',
          content: message,
        },
      ],
      max_tokens: 500,
    });

    return completion.choices[0]?.message?.content || 'No response generated.';
  } catch (error) {
    console.error('Error calling OpenRouter:', error);
    return 'Sorry, I encountered an error while processing your request.';
  }
}

export async function POST(request: NextRequest) {
  try {
    const { message } = await request.json();

    if (!message) {
      return NextResponse.json(
        { error: 'Message is required' },
        { status: 400 }
      );
    }

    // First, try to find answer in Google Sheets
    const sheetsData = await getGoogleSheetsData();
    const sheetsAnswer = searchInData(sheetsData, message);

    if (sheetsAnswer) {
      return NextResponse.json({
        answer: sheetsAnswer,
        source: 'google_sheets',
      });
    }

    // If not found, use OpenRouter
    const openRouterAnswer = await getOpenRouterResponse(message);

    return NextResponse.json({
      answer: openRouterAnswer,
      source: 'openrouter',
    });
  } catch (error) {
    console.error('Error processing request:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
