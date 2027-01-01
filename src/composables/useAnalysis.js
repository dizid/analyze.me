import { ref, computed } from 'vue'
import axios from 'axios'
import { useAuth } from './useAuth'

// Rate-limited function path, see netlify/functions/analyze.mjs
const ANALYZE_URL = '/api/analyze'

// Helper for delay
const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms))

export function useAnalysis() {
  const isAnalyzing = ref(false)
  const analysisResult = ref(null)
  const error = ref(null)
  const { getIdToken } = useAuth()

  const analyze = async (documentContent, prompt, options = {}) => {
    isAnalyzing.value = true
    error.value = null
    analysisResult.value = null

    const maxRetries = 3
    let lastError = null

    for (let attempt = 0; attempt < maxRetries; attempt++) {
      try {
        const token = getIdToken()
        const response = await axios.post(
        ANALYZE_URL,
        {
          content: documentContent,
          prompt: prompt,
          model: options.model || 'claude-sonnet-4-20250514',
          temperature: options.temperature || 0.7,
          max_tokens: options.max_tokens || 400,
          output_length: options.output_length || 'middle',
        },
        {
          timeout: 60000, // 60 second timeout
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
        }
      )

        analysisResult.value = {
          content: response.data.analysis,
          timestamp: new Date().toISOString(),
          promptUsed: prompt,
          model: options.model || 'claude-sonnet-4-20250514',
          usage: response.data.usage,
          demo: response.data.demo === true,
        }

        isAnalyzing.value = false
        return analysisResult.value
      } catch (err) {
        lastError = err

        // Retry on rate limit (429) with exponential backoff
        if (err.response?.status === 429 && attempt < maxRetries - 1) {
          const waitTime = Math.pow(2, attempt + 1) * 1000 // 2s, 4s, 8s
          await delay(waitTime)
          continue
        }

        // Don't retry other errors
        break
      }
    }

    // All retries failed - handle error
    if (lastError.code === 'ECONNABORTED') {
      error.value = 'Analysis timed out. Please try again.'
    } else if (lastError.response?.status === 429) {
      // The daily limit sends its own message; the platform rate limit does not
      error.value = lastError.response.data?.error || 'Rate limit exceeded. Please wait a moment and try again.'
    } else if (lastError.response?.status === 401) {
      error.value = 'Session expired. Please sign in again to continue.'
    } else if (lastError.response?.data?.error) {
      error.value = lastError.response.data.error
    } else {
      error.value = 'Failed to analyze document. Please try again.'
    }

    isAnalyzing.value = false
    throw lastError
  }

  const clearResult = () => {
    analysisResult.value = null
    error.value = null
  }

  return {
    isAnalyzing: computed(() => isAnalyzing.value),
    analysisResult: computed(() => analysisResult.value),
    error: computed(() => error.value),
    analyze,
    clearResult,
  }
}
