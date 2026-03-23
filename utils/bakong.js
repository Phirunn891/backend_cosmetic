const {BakongKHQR, khqrData} = require('bakong-khqr');

/**
 * @typedef {Object} khqrData
 * @property {Object} currency
 * @property {number} currency.usd
 * @property {number} currency.khr
 */

/**
 * @typedef {"merchant" | "individual"} merchantType
 */

/**
 * @typedef {Object} IndividualInfo
 * @property {string} bakongAccountID
 * @property {string} merchantName
 * @property {string} [merchantCity]
 * @property {string} [accountInformation]
 * @property {string} acquiringBank
 * @property {number} [currency]
 * @property {number} [amount]
 * @property {string} [billNumber]
 * @property {string} [storeLabel]
 * @property {string} [terminalLabel]
 * @property {string} [mobileNumber]
 * @property {string} [purposeOfTransaction]
 * @property {string} [languagePreference]
 * @property {string} [merchantNameAlternateLanguage]
 * @property {string} [merchantCityAlternateLanguage]
 * @property {string} [upiMerchantAccount]
 */

/**
 * @typedef {IndividualInfo & { merchantID: string }} MerchantInfo
 */

/**
 * @typedef {Object} KHQRResponse
 * @property {Object} status
 * @property {number} status.code
 * @property {number|null} status.errorCode
 * @property {string|null} status.message
 * @property {any|null} data
 */

const CURRENCY = {
    usd: khqrData.currency.usd,
    khr: khqrData.currency.khr
};

/**
 * Generate a Bakong KHQR string using generateMerchant.
 * @param {number} amount - Amount in USD or KHR depending on currencyCode
 * @param {'usd'|'khr'} currencyCode
 * @param {string} billNumber - Unique bill/session reference (max 25 chars)
 * @returns {{ qrString: string, md5: string } | { failedStatus: object } | { exceptionMessage: string, stack: string }}
 */
const generateQR = (amount, currencyCode = 'usd', billNumber = '') => {
    try { // Enforce 25-char limit required by KHQR spec
        const bill = (billNumber || `INV${
            Date.now()
        }`).slice(0, 25);

        // The backend controller calculates `amount` in base USD (the product's default price).
        // If the user requested KHR, convert to KHR and set currency flag to KHR.
        // If the user requested USD, keep as USD and set currency flag to USD.
        const finalAmount = currencyCode === 'khr' ? Math.round(amount * 4100) : amount;
        const finalCurrency = currencyCode === 'khr' ? CURRENCY.khr : CURRENCY.usd;

        /** @type {MerchantInfo} */
        const merchantInfo = {
            merchantID: "1456",
            bakongAccountID: "bun_sengtri@bkrt",
            merchantName: "SENGTREE bUN",
            acquiringBank: "National Bank of Cambodia",
            mobileNumber: "85599706869",
            merchantCity: "Phnom Penh",
            currency: finalCurrency,
            amount: finalAmount,
            billNumber: bill,

            // Required by the bakong-khqr library (errorCode 45 if missing)
            expirationTimestamp: Date.now() + 5 * 60 * 1000
        };


        const khqr = new BakongKHQR();
        const res = khqr.generateMerchant(merchantInfo);

        console.log('[Bakong] status:', JSON.stringify(res ?. status));

        if (! res || res.status.code !== 0 || ! res.data) {
            console.error('[Bakong] failed:', JSON.stringify(res ?. status));
            return {
                failedStatus: res ?. status
            };
        }

        return {qrString: res.data.qr, md5: res.data.md5};
    } catch (err) {
        console.error('[Bakong] exception:', err.message || err);
        return {exceptionMessage: err.message, stack: err.stack};
    }
};

/**
 * Verify payment status via Bakong API (check_transaction_by_md5).
 * @param {string} md5 - MD5 hash from the generated QR
 * @returns {Promise<{ isPaid: boolean, data: any }>}
 */
const verifyPayment = async (md5) => {
    const token = process.env.BAKONG_TOKEN;
    const baseUrl = process.env.BAKONG_API_URL || 'https://api-bakong.nbc.gov.kh';

    const headers = {
        'Content-Type': 'application/json'
    };
    if (token) {
        headers['Authorization'] = `Bearer ${token}`;
    }

    try {
        // --- Development Simulation Mode ---
        // If BAKONG_TEST_MODE is true, we bypass the real NBC call and simulate success.
        // This is useful for testing the success UI/Sale creation when on a blocked IP (like Render).
        if (process.env.BAKONG_TEST_MODE === 'true') {
            console.warn('[Bakong Check] SIMULATION MODE ACTIVE. Skipping real NBC call.');
            // We return responseCode 0 and simulated data.
            const simulatedJson = {
                responseCode: 0,
                message: "Pay success (Simulated)",
                data: {
                    hash: md5,
                    externalTransactionId: "SIM_" + Date.now(),
                    amount: 0.05,
                    currency: "USD"
                }
            };
            return { isPaid: true, data: simulatedJson };
        }

        const res = await fetch(`${baseUrl}/v1/check_transaction_by_md5`, {
            method: 'POST',
            headers,
            body: JSON.stringify({md5})
        });

        console.log('[Bakong] Checking MD5:', md5);

        const contentType = res.headers.get('content-type');
        if (!res.ok || !contentType || !contentType.includes('application/json')) {
            const text = await res.text();
            console.error(`[Bakong Check] API Error: ${res.status} ${res.statusText}`);
            console.error(`[Bakong Check] Response Body: ${text.slice(0, 200)}...`);
            return {
                isPaid: false,
                error: `Bakong API returned ${res.status}: ${res.statusText}. Your server IP might be blocked by NBC (Cambodia).`
            };
        }

        const json = await res.json();
        console.log('[Bakong Check] Response:', JSON.stringify(json, null, 2));

        // responseCode === 0 and a non-null data object means payment confirmed
        const isPaid = json?.responseCode === 0 && !!json?.data;

        return {isPaid, data: json};
    } catch (err) {
        console.error('[Bakong Check] Fetch error:', err.message);
        return { isPaid: false, error: err.message };
    }
};

module.exports = {
    generateQR,
    verifyPayment,
    CURRENCY
};
