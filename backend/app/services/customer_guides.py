"""Customer-facing versions of the branch process guides, written out in English,
Hindi and Marathi so the frontline desk and Policy Help can answer in those
languages without an LLM key. PROCESS_GUIDES (multilingual.py) holds the same
procedures as instructions for staff; these say the same thing to the customer.
Facts, numbers and timelines are identical to the staff guides.
"""
import re
from typing import Optional

CUSTOMER_GUIDES = {
    "account_opening": {
        "en": ("Opening a savings account", [
            "Share your full name, date of birth and mobile number.",
            "Bring your KYC documents: Aadhaar and PAN (or Form 60 if you don't have a PAN).",
            "We will take a live photograph and your signature at the branch.",
            "We will explain the minimum balance, debit card and net banking options.",
            "Add a nominee and confirm your communication address.",
            "Once the form is submitted, your account number and welcome kit are issued within 2 working days.",
        ]),
        "hi": ("बचत खाता खोलना", [
            "अपना पूरा नाम, जन्म तिथि और मोबाइल नंबर बताइए।",
            "अपने केवाईसी दस्तावेज़ लाइए: आधार और पैन (पैन न हो तो फ़ॉर्म 60)।",
            "शाखा में आपकी लाइव फ़ोटो और हस्ताक्षर लिए जाएँगे।",
            "हम आपको न्यूनतम शेष राशि, डेबिट कार्ड और नेट बैंकिंग के विकल्प समझाएँगे।",
            "एक नॉमिनी जोड़िए और पत्राचार का अपना पता पक्का कीजिए।",
            "फ़ॉर्म जमा होने के बाद 2 कार्य दिवसों में आपका खाता नंबर और वेलकम किट दे दी जाएगी।",
        ]),
        "mr": ("बचत खाते उघडणे", [
            "तुमचे पूर्ण नाव, जन्मतारीख आणि मोबाइल नंबर सांगा.",
            "तुमची केवायसी कागदपत्रे आणा: आधार आणि पॅन (पॅन नसल्यास फॉर्म 60).",
            "शाखेत तुमचा थेट फोटो आणि स्वाक्षरी घेतली जाईल.",
            "आम्ही तुम्हाला किमान शिल्लक, डेबिट कार्ड आणि नेट बँकिंगचे पर्याय समजावून सांगू.",
            "एक नॉमिनी जोडा आणि तुमचा पत्रव्यवहाराचा पत्ता निश्चित करा.",
            "फॉर्म जमा झाल्यावर 2 कामकाजाच्या दिवसांत तुमचा खाते क्रमांक आणि वेलकम किट दिले जाईल.",
        ]),
    },
    "loan_enquiry": {
        "en": ("Home or personal loan enquiry", [
            "Tell us the purpose of the loan, the amount and the tenure you prefer.",
            "We will check your eligibility: income proof, existing EMIs and credit score.",
            "We will explain the interest rate type (fixed or floating) and the processing fee.",
            "We will share an EMI estimate for the amount and tenure you want.",
            "Documents needed: ID proof, address proof, the last 6 months' bank statement and salary slips.",
            "We will book a follow-up meeting for you with the loan officer.",
        ]),
        "hi": ("गृह / व्यक्तिगत ऋण की जानकारी", [
            "ऋण का उद्देश्य, राशि और आप कितनी अवधि के लिए ऋण चाहते हैं, यह बताइए।",
            "हम आपकी पात्रता जाँचेंगे: आय का प्रमाण, मौजूदा किस्तें (EMI) और क्रेडिट स्कोर।",
            "हम ब्याज दर का प्रकार (स्थिर या परिवर्तनशील) और प्रोसेसिंग शुल्क समझाएँगे।",
            "आपकी चाही गई राशि और अवधि के लिए किस्त (EMI) का अनुमान बताएँगे।",
            "ज़रूरी दस्तावेज़: पहचान का प्रमाण, पते का प्रमाण, पिछले 6 महीनों का खाता विवरण और वेतन पर्चियाँ।",
            "हम ऋण अधिकारी के साथ आपकी अगली मुलाक़ात तय करेंगे।",
        ]),
        "mr": ("गृह / वैयक्तिक कर्जाची चौकशी", [
            "कर्जाचा उद्देश, रक्कम आणि तुम्हाला हवा असलेला कालावधी सांगा.",
            "आम्ही तुमची पात्रता तपासू: उत्पन्नाचा पुरावा, सध्याचे हप्ते (EMI) आणि क्रेडिट स्कोअर.",
            "आम्ही व्याजदराचा प्रकार (स्थिर किंवा बदलता) आणि प्रक्रिया शुल्क समजावून सांगू.",
            "तुम्हाला हवी असलेली रक्कम आणि कालावधी यासाठी हप्त्याचा (EMI) अंदाज सांगू.",
            "लागणारी कागदपत्रे: ओळखीचा पुरावा, पत्त्याचा पुरावा, मागील 6 महिन्यांचे बँक स्टेटमेंट आणि पगाराच्या स्लिप.",
            "आम्ही कर्ज अधिकाऱ्यासोबत तुमची पुढील भेट ठरवू.",
        ]),
    },
    "kyc_update": {
        "en": ("KYC update / re-KYC", [
            "We will verify your identity with an OTP sent to your registered mobile number.",
            "Bring your updated Aadhaar, PAN or address proof, as applicable.",
            "Your name must match your Aadhaar exactly, including spaces and initials.",
            "Once re-KYC is submitted, any restrictions on your account are lifted within 24 hours.",
        ]),
        "hi": ("केवाईसी अपडेट / री-केवाईसी", [
            "आपके पंजीकृत मोबाइल नंबर पर भेजे गए ओटीपी से आपकी पहचान सत्यापित की जाएगी।",
            "ज़रूरत के अनुसार अपना अपडेटेड आधार, पैन या पते का प्रमाण लाइए।",
            "आपका नाम आधार से बिल्कुल मेल खाना चाहिए, स्पेस और इनिशियल सहित।",
            "री-केवाईसी जमा होने के बाद 24 घंटे के भीतर आपके खाते पर लगी पाबंदियाँ हटा दी जाएँगी।",
        ]),
        "mr": ("केवायसी अपडेट / री-केवायसी", [
            "तुमच्या नोंदणीकृत मोबाइल नंबरवर पाठवलेल्या ओटीपीने तुमची ओळख पडताळली जाईल.",
            "आवश्यकतेनुसार तुमचे अद्ययावत आधार, पॅन किंवा पत्त्याचा पुरावा आणा.",
            "तुमचे नाव आधारवरील नावाशी अगदी जुळले पाहिजे, स्पेस आणि आद्याक्षरांसह.",
            "री-केवायसी जमा झाल्यावर 24 तासांच्या आत तुमच्या खात्यावरील निर्बंध काढले जातील.",
        ]),
    },
    "card_block": {
        "en": ("Lost or stolen card", [
            "We will block your card immediately, before anything else.",
            "We will go through your last few transactions with you and flag any you don't recognise.",
            "Under RBI's zero-liability rules, if you report within 3 working days you bear no loss for unauthorized transactions.",
            "We will raise a complaint for any disputed transaction and give you the reference number.",
            "A replacement card will be ordered; it arrives in 5-7 working days.",
        ]),
        "hi": ("खोया / चोरी हुआ कार्ड", [
            "हम सबसे पहले आपका कार्ड तुरंत ब्लॉक करेंगे।",
            "हम आपके साथ हाल के लेन-देन देखेंगे और जिन्हें आप नहीं पहचानते, उन्हें चिह्नित करेंगे।",
            "आरबीआई के शून्य-देयता (zero liability) नियमों के अनुसार, 3 कार्य दिवसों के भीतर सूचना देने पर अनधिकृत लेन-देन का कोई नुकसान आपको नहीं उठाना पड़ेगा।",
            "विवादित लेन-देन के लिए हम शिकायत दर्ज करेंगे और आपको संदर्भ संख्या देंगे।",
            "नया कार्ड मँगाया जाएगा; यह 5-7 कार्य दिवसों में पहुँच जाएगा।",
        ]),
        "mr": ("हरवलेले / चोरीला गेलेले कार्ड", [
            "आम्ही सर्वात आधी तुमचे कार्ड लगेच ब्लॉक करू.",
            "आम्ही तुमच्यासोबत अलीकडचे व्यवहार तपासू आणि तुम्ही न ओळखलेले व्यवहार नोंदवू.",
            "आरबीआयच्या शून्य-दायित्व (zero liability) नियमांनुसार, 3 कामकाजाच्या दिवसांत कळवल्यास अनधिकृत व्यवहारांचे कोणतेही नुकसान तुम्हाला सोसावे लागणार नाही.",
            "वादग्रस्त व्यवहारासाठी आम्ही तक्रार नोंदवू आणि तुम्हाला संदर्भ क्रमांक देऊ.",
            "नवीन कार्ड मागवले जाईल; ते 5-7 कामकाजाच्या दिवसांत मिळेल.",
        ]),
    },
    "unauthorized_txn": {
        "en": ("Reporting an unauthorized transaction", [
            "Tell us the transaction date, amount and channel (UPI, card or net banking).",
            "We will block the affected card or account access and reset your credentials.",
            "You are protected by RBI's zero-liability rules: the amount is credited back provisionally (shadow reversal) within 10 working days.",
            "We will log a complaint with the transaction details.",
            "You will get a complaint ID; if it isn't resolved in 30 days, you can escalate to the RBI Ombudsman.",
        ]),
        "hi": ("अनधिकृत लेन-देन की शिकायत", [
            "लेन-देन की तारीख, राशि और माध्यम (यूपीआई, कार्ड या नेट बैंकिंग) बताइए।",
            "हम प्रभावित कार्ड या खाते की पहुँच ब्लॉक करेंगे और आपके लॉगिन विवरण रीसेट करेंगे।",
            "आप आरबीआई के शून्य-देयता नियमों से सुरक्षित हैं: 10 कार्य दिवसों के भीतर राशि अस्थायी रूप से आपके खाते में वापस जमा (शैडो रिवर्सल) कर दी जाएगी।",
            "हम लेन-देन के विवरण के साथ आपकी शिकायत दर्ज करेंगे।",
            "आपको शिकायत संख्या मिलेगी; 30 दिनों में समाधान न होने पर आप आरबीआई लोकपाल के पास शिकायत ले जा सकते हैं।",
        ]),
        "mr": ("अनधिकृत व्यवहाराची तक्रार", [
            "व्यवहाराची तारीख, रक्कम आणि माध्यम (यूपीआय, कार्ड किंवा नेट बँकिंग) सांगा.",
            "आम्ही संबंधित कार्ड किंवा खात्याचा ॲक्सेस ब्लॉक करू आणि तुमचे लॉगिन तपशील रीसेट करू.",
            "तुम्ही आरबीआयच्या शून्य-दायित्व नियमांनुसार सुरक्षित आहात: 10 कामकाजाच्या दिवसांत रक्कम तात्पुरती तुमच्या खात्यात परत जमा (शॅडो रिव्हर्सल) केली जाईल.",
            "आम्ही व्यवहाराच्या तपशीलांसह तुमची तक्रार नोंदवू.",
            "तुम्हाला तक्रार क्रमांक मिळेल; 30 दिवसांत निराकरण न झाल्यास तुम्ही आरबीआय लोकपालांकडे तक्रार करू शकता.",
        ]),
    },
}

AUTHORED_LANGS = ("en", "hi", "mr")


def base(lang: Optional[str]) -> str:
    return (lang or "en").replace("_", "-").split("-")[0].lower()


def customer_guide(guide_id: str, lang: str) -> Optional[tuple[str, list[str]]]:
    """(title, steps) of a guide for the customer in `lang`, if written out in that language."""
    return CUSTOMER_GUIDES.get(guide_id, {}).get(base(lang))


def customer_guide_text(guide_id: str, lang: str) -> Optional[str]:
    """The guide as one answer to read or speak, or None if not written in `lang`."""
    g = customer_guide(guide_id, lang)
    if not g:
        return None
    title, steps = g
    return f"{title}: " + " ".join(f"{i}. {step}" for i, step in enumerate(steps, 1))


# Words far more common in one of Hindi / Marathi than the other (both use Devanagari).
_MARATHI_MARKERS = ["आहे", "आहेत", "मला", "माझ", "तुम्ही", "करायच", "हवे", "हवं", "काय", "कसे", "कसं", "आणि", "उघड", "हरवल", "पाहिजे", "ळ"]
_HINDI_MARKERS = ["है", "हैं", "मुझे", "मेरा", "मेरी", "क्या", "कैसे", "करना", "चाहिए", "और", "खोल", "खो गया"]
_DEVANAGARI = re.compile(r"[ऀ-ॿ]")


def detect_lang(text: str, hint: Optional[str] = None) -> str:
    """Language of a question: Devanagari is Hindi or Marathi (by marker words, else the
    hint, else Hindi), other scripts follow the hint, Latin text is English."""
    hint_base = base(hint)
    if _DEVANAGARI.search(text or ""):
        mr = sum(m in text for m in _MARATHI_MARKERS)
        hi = sum(m in text for m in _HINDI_MARKERS)
        if mr > hi:
            return "mr-IN"
        if hi > mr:
            return "hi-IN"
        return hint if hint_base in ("hi", "mr") else "hi-IN"
    if hint and hint_base not in ("en", "hi", "mr"):
        return hint
    return "en-IN"
