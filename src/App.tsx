import React, { useState, useEffect, useRef } from 'react';
import { 
  Sprout, 
  Users, 
  MessageCircle, 
  Camera, 
  Leaf, 
  Send, 
  User, 
  LogOut, 
  Plus,
  MessageSquare,
  Search,
  ChevronRight,
  TrendingUp,
  TrendingDown,
  MapPin,
  Bot,
  Share2,
  Mic,
  MicOff,
  Sun,
  Moon,
  Languages,
  ArrowRight,
  Video,
  X,
  ShieldCheck,
  Droplets,
  Wrench
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { auth, db, signInWithGoogle, handleFirestoreError, OperationType } from './lib/firebase';
import { onAuthStateChanged, signOut, User as FirebaseUser } from 'firebase/auth';
import { collection, query, orderBy, onSnapshot, addDoc, serverTimestamp, getDocs, where, doc, updateDoc, setDoc } from 'firebase/firestore';
import { getAgriculturalAdvice, getPesticideDetails, speakText, analyzePost } from './lib/gemini';
import Markdown from 'react-markdown';

// Types
interface Post {
  id: string;
  userId: string;
  authorName: string;
  content: string;
  imageUrl?: string;
  cropType?: string;
  createdAt: any;
}

interface Comment {
  id: string;
  postId: string;
  userId: string;
  authorName: string;
  content: string;
  createdAt: any;
}

interface ChatMessage {
  role: 'user' | 'model';
  text: string;
  image?: string;
  video?: string;
}

const LANG_VOICES = {
  'English': { 
    code: 'en-US', 
    label: 'Ask AgBot about crops...', 
    thinking: 'Thinking...',
    search: 'Search Image'
  },
  'Hindi': { 
    code: 'hi-IN', 
    label: 'फसलों के बारे में पूछें...', 
    thinking: 'सोच रहे हैं...',
    search: 'चित्र खोजें'
  },
  'Telugu': { 
    code: 'te-IN', 
    label: 'పంటల గురించి అడగండి...', 
    thinking: 'ఆలోచిస్తున్నాను...',
    search: 'చిత్రాన్ని వెతకండి'
  },
  'Spanish': { code: 'es-ES', label: 'Pregunta a AgBot...', thinking: 'Pensando...', search: 'Buscar imagen' },
  'French': { code: 'fr-FR', label: 'Demander à AgBot...', thinking: 'En réflexion...', search: 'Rechercher' }
};

export default function App() {
  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [posts, setPosts] = useState<Post[]>([]);
  const [comments, setComments] = useState<Record<string, Comment[]>>({});
  const [activeTab, setActiveTab] = useState<'feed' | 'ai' | 'knowledge' | 'profile'>('feed');
  const [loading, setLoading] = useState(true);
  const [aiHistory, setAiHistory] = useState<ChatMessage[]>([]);
  const [aiMessage, setAiMessage] = useState('');
  const [isAiTyping, setIsAiTyping] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [profileData, setProfileData] = useState<{ displayName: string, bio: string, location: string, farmSize: string, primaryCrops: string, experience: string } | null>(null);
  const [suggestedFarmers, setSuggestedFarmers] = useState<any[]>([]);
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [selectedLanguage, setSelectedLanguage] = useState('English');
  const [showLanguageOverlay, setShowLanguageOverlay] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState<number | null>(null);

  // Initialize Language
  useEffect(() => {
    const savedLang = localStorage.getItem('agrilink_lang');
    if (savedLang) {
      setSelectedLanguage(savedLang);
      setShowLanguageOverlay(false);
    } else {
      setShowLanguageOverlay(true);
    }
  }, []);

  const handleLanguageSelect = (lang: string) => {
    setSelectedLanguage(lang);
    localStorage.setItem('agrilink_lang', lang);
    setShowLanguageOverlay(false);
  };
  const [speakingRate, setSpeakingRate] = useState(1);
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [chatImage, setChatImage] = useState<string | null>(null);
  const [chatVideo, setChatVideo] = useState<string | null>(null);
  const [isRecordingVideo, setIsRecordingVideo] = useState(false);
  const [showRecorder, setShowRecorder] = useState(false);
  const [selectedKnowledge, setSelectedKnowledge] = useState<any | null>(null);
  const [postInsights, setPostInsights] = useState<Record<string, string>>({});
  const [isAnalyzingPost, setIsAnalyzingPost] = useState<string | null>(null);
  const [marketBriefing, setMarketBriefing] = useState<string | null>(null);
  const [isLoadingBriefing, setIsLoadingBriefing] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
      const mediaRecorder = new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder;
      chunksRef.current = [];

      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      mediaRecorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: 'video/webm' });
        const reader = new FileReader();
        reader.onloadend = () => {
          setChatVideo(reader.result as string);
          setShowRecorder(false);
          // Stop all tracks
          stream.getTracks().forEach(track => track.stop());
        };
        reader.readAsDataURL(blob);
      };

      mediaRecorder.start();
      setIsRecordingVideo(true);

      // Auto-stop after 10 seconds
      setTimeout(() => {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state === "recording") {
          stopRecording();
        }
      }, 10000);
    } catch (err) {
      console.error("Error accessing camera/mic:", err);
      alert("Please allow camera and microphone access to record video.");
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && isRecordingVideo) {
      mediaRecorderRef.current.stop();
      setIsRecordingVideo(false);
    }
  };

  const [showComments, setShowComments] = useState<string | null>(null);
  const [sharedPostId, setSharedPostId] = useState<string | null>(null);
  const [selectedPesticide, setSelectedPesticide] = useState<string | null>(null);
  const [pesticideDetails, setPesticideDetails] = useState<string | null>(null);
  const [isDetailLoading, setIsDetailLoading] = useState(false);
  const [darkMode, setDarkMode] = useState(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('darkMode');
      if (saved !== null) return saved === 'true';
      return window.matchMedia('(pre-perfers-color-scheme: dark)').matches;
    }
    return false;
  });
  const chatEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const chatFileInputRef = useRef<HTMLInputElement>(null);

  // Dark Mode Toggle
  useEffect(() => {
    if (darkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    localStorage.setItem('darkMode', darkMode.toString());
  }, [darkMode]);

  // Auth Listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currUser) => {
      setUser(currUser);
    });
    return () => unsubscribe();
  }, []);

  // Posts Listener
  useEffect(() => {
    const q = query(collection(db, 'posts'), orderBy('createdAt', 'desc'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const postsData = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      })) as Post[];
      setPosts(postsData);
      setLoading(false);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'posts');
    });
    return () => unsubscribe();
  }, []);

  // Load User Chat History
  useEffect(() => {
    if (!user) return;
    const q = query(collection(db, 'consultations'), where('userId', '==', user.uid));
    getDocs(q).then(snapshot => {
      if (!snapshot.empty) {
        setAiHistory(snapshot.docs[0].data().messages || []);
      }
    });
  }, [user]);

  // Profile Listener
  useEffect(() => {
    if (!user) {
      setProfileData(null);
      return;
    }
    const unsubscribe = onSnapshot(doc(db, 'users', user.uid), (snapshot) => {
      if (snapshot.exists()) {
        const data = snapshot.data();
        setProfileData({
          displayName: data.displayName || user.displayName || 'Farmer',
          bio: data.bio || '',
          location: data.location || '',
          farmSize: data.farmSize || '',
          primaryCrops: data.primaryCrops || '',
          experience: data.experience || ''
        });
      }
    }, (error) => {
      console.error("Profile fetch error:", error);
    });
    return () => unsubscribe();
  }, [user]);
  
  // Suggested Farmers Listener
  useEffect(() => {
    if (!user) return;
    
    const crops = profileData?.primaryCrops?.split(',').map(c => c.trim().toLowerCase()) || [];
    const location = profileData?.location?.trim().toLowerCase() || "";

    const q = query(collection(db, 'users'), where('uid', '!=', user.uid));
    getDocs(q).then(snapshot => {
      const allUsers = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() as any }));
      const matches = allUsers.map((u: any) => {
        const otherCrops = u.primaryCrops?.split(',').map((c: any) => c.trim().toLowerCase()) || [];
        const otherLocation = u.location?.trim().toLowerCase() || "";
        
        const cropMatch = crops.some(c => otherCrops.includes(c));
        const locationMatch = location && otherLocation && location === otherLocation;
        
        return {
          ...u,
          matchType: {
            crops: cropMatch,
            location: locationMatch
          },
          score: (cropMatch ? 1 : 0) + (locationMatch ? 2 : 0) // Location match is weighted higher
        };
      })
      .filter(u => u.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 4);
      
      setSuggestedFarmers(matches);
    });
  }, [user, profileData]);

  // Scroll Chat to Bottom
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [aiHistory]);

  // Comments Listener
  useEffect(() => {
    const q = query(collection(db, 'comments'), orderBy('createdAt', 'asc'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const commentsMap: Record<string, Comment[]> = {};
      snapshot.docs.forEach(doc => {
        const data = doc.data() as Comment;
        if (!commentsMap[data.postId]) commentsMap[data.postId] = [];
        commentsMap[data.postId].push({ id: doc.id, ...data });
      });
      setComments(commentsMap);
    });
    return () => unsubscribe();
  }, []);

  const handleAddComment = async (postId: string, content: string) => {
    if (!user) return signInWithGoogle();
    if (!content.trim()) return;

    try {
      await addDoc(collection(db, 'comments'), {
        postId,
        userId: user.uid,
        authorName: user.displayName || 'Farmer',
        content,
        createdAt: serverTimestamp()
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'comments');
    }
  };

  const KnowledgeItem = ({ title, desc, content, icon: Icon }: { title: string, desc: string, content: string, icon: any }) => (
    <div 
      onClick={() => setSelectedKnowledge({ title, desc, content, icon: Icon })}
      className="bg-white dark:bg-dark-surface p-6 rounded-3xl border border-gray-100 dark:border-dark-border shadow-sm hover:shadow-xl hover:border-leaf/20 hover:-translate-y-1 transition-all cursor-pointer group"
    >
      <div className="bg-leaf/10 dark:bg-leaf/20 w-12 h-12 rounded-2xl flex items-center justify-center text-leaf mb-4 group-hover:bg-leaf group-hover:text-white transition-colors">
        <Icon size={24} />
      </div>
      <h4 className="font-bold text-base mb-2 group-hover:text-leaf dark:text-dark-text transition-colors">{title}</h4>
      <p className="text-xs text-gray-500 dark:text-dark-muted leading-relaxed">{desc}</p>
    </div>
  );

  const playBase64Audio = (base64: string) => {
    try {
      const binary = atob(base64);
      const len = binary.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
          bytes[i] = binary.charCodeAt(i);
      }
      
      const audioContext = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });
      audioContext.decodeAudioData(bytes.buffer, (buffer) => {
          const source = audioContext.createBufferSource();
          source.buffer = buffer;
          source.connect(audioContext.destination);
          source.onended = () => {
              setIsSpeaking(null);
              audioContext.close();
          };
          source.start(0);
      });
    } catch (err) {
      console.error("Audio Playback Error:", err);
      setIsSpeaking(null);
    }
  };

  const speakAiResponse = async (text: string, index: number) => {
    if (isSpeaking === index) {
      setIsSpeaking(null);
      return;
    }
    
    setIsSpeaking(index);
    const audioBase64 = await speakText(text, selectedLanguage);
    if (audioBase64) {
      playBase64Audio(audioBase64);
    } else {
      // Fallback to native TTS if Gemini TTS fails
      const utterance = new SpeechSynthesisUtterance(text.replace(/\[\[.*?\]\]/g, ''));
      const langData = LANG_VOICES[selectedLanguage as keyof typeof LANG_VOICES] || LANG_VOICES['English'];
      utterance.lang = langData.code;
      utterance.onend = () => setIsSpeaking(null);
      window.speechSynthesis.speak(utterance);
    }
  };

  const handleAnalyzePost = async (post: Post) => {
    if (isAnalyzingPost) return;
    setIsAnalyzingPost(post.id);
    try {
      const insight = await analyzePost(post.cropType || 'Crop Issue', post.content, post.imageUrl || undefined, selectedLanguage);
      setPostInsights(prev => ({ ...prev, [post.id]: insight }));
    } catch (err) {
      console.error("Analysis Error:", err);
    } finally {
      setIsAnalyzingPost(null);
    }
  };

  const fetchMarketBriefing = async () => {
    if (isLoadingBriefing) return;
    setIsLoadingBriefing(true);
    try {
      const prompt = `Give a short real-time market price briefing and weather outlook for ${profileData?.location || 'my region'} focusing on ${profileData?.primaryCrops || 'common crops'}. Use search grounding.`;
      const advice = await getAgriculturalAdvice(prompt, [], undefined, undefined, selectedLanguage, profileData || undefined);
      setMarketBriefing(advice);
    } catch (err) {
      console.error("Briefing Error:", err);
    } finally {
      setIsLoadingBriefing(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'knowledge' && !marketBriefing && profileData) {
      fetchMarketBriefing();
    }
  }, [activeTab, profileData, marketBriefing]);
  
  const startListening = () => {
    try {
      const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      if (!SpeechRecognition) {
        console.error("Voice recognition is not supported in this browser.");
        return;
      }

      const recognition = new SpeechRecognition();
      const langData = LANG_VOICES[selectedLanguage as keyof typeof LANG_VOICES] || LANG_VOICES['English'];
      recognition.lang = langData.code;
      recognition.continuous = false;
      recognition.interimResults = false;

      recognition.onstart = () => {
        setIsListening(true);
      };

      recognition.onresult = (event: any) => {
        const transcript = event.results[0][0].transcript;
        if (transcript) {
          setAiMessage(prev => prev + (prev ? ' ' : '') + transcript);
        }
        setIsListening(false);
      };

      recognition.onerror = (event: any) => {
        console.error("Speech recognition error:", event.error);
        setIsListening(false);
      };

      recognition.onend = () => {
        setIsListening(false);
      };

      recognition.start();
    } catch (err) {
      console.error("Speech Recognition failed to start:", err);
      setIsListening(false);
    }
  };

  const handlePesticideClick = async (name: string) => {
    const query = name.replace(/\[\[|\]\]/g, '').trim();
    setSelectedPesticide(query);
    setIsDetailLoading(true);
    setPesticideDetails(null);
    try {
      const details = await getPesticideDetails(query, selectedLanguage);
      setPesticideDetails(details);
    } catch (err) {
      console.error("Failed to fetch pesticide details:", err);
      setPesticideDetails("Could not load details at this time.");
    } finally {
      setIsDetailLoading(false);
    }
  };

  const PesticideModal = () => (
    <AnimatePresence>
      {selectedPesticide && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setSelectedPesticide(null)}
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
          />
          <motion.div 
            initial={{ opacity: 0, scale: 0.95, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 20 }}
            className="relative w-full max-w-2xl bg-white dark:bg-dark-surface rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh] transition-colors"
          >
            <div className="p-6 border-b border-gray-100 dark:border-dark-border flex items-center justify-between bg-amber-500">
              <div className="flex items-center gap-3 text-white">
                <ShieldCheck size={28} />
                <div>
                  <h3 className="text-xl font-black uppercase tracking-wider leading-none">{selectedPesticide}</h3>
                  <p className="text-[10px] uppercase font-bold opacity-80 mt-1 tracking-widest">Verified Treatment Prescription</p>
                </div>
              </div>
              <button 
                onClick={() => setSelectedPesticide(null)}
                className="p-2 hover:bg-white/20 rounded-full transition-colors text-white"
              >
                <Plus className="rotate-45" size={24} />
              </button>
            </div>
            
            <div className="flex-1 overflow-y-auto p-8 bg-amber-50/10">
              {!isDetailLoading && (
                <div className="bg-red-50 dark:bg-red-900/10 p-5 rounded-2xl border border-red-100 dark:border-red-900/20 mb-8 flex items-start gap-4">
                  <div className="bg-red-500 text-white p-2 rounded-xl shrink-0">
                    <X size={16} />
                  </div>
                  <div>
                    <h5 className="text-[10px] font-black text-red-600 uppercase tracking-widest mb-1">Safety First</h5>
                    <p className="text-[11px] text-red-900 dark:text-red-200/80 leading-relaxed font-medium">
                      Always wear gloves and a face mask during application. Keep away from children and water sources. Wash hands thoroughly with soap after use.
                    </p>
                  </div>
                </div>
              )}
              
              {isDetailLoading ? (
                <div className="py-20 flex flex-col items-center justify-center gap-4">
                   <div className="w-12 h-12 border-4 border-amber-500/20 border-t-amber-500 rounded-full animate-spin" />
                   <p className="text-sm font-bold text-amber-600 animate-pulse uppercase tracking-widest">Consulting Agronomy Database...</p>
                </div>
              ) : (
                <div className="prose prose-sm max-w-none dark:prose-invert">
                  <div className="markdown-body dark:text-dark-text bg-white dark:bg-dark-surface p-8 rounded-[2rem] shadow-inner border border-amber-100 dark:border-dark-border">
                    <Markdown>{pesticideDetails || ''}</Markdown>
                  </div>
                </div>
              )}
            </div>

            <div className="p-6 bg-gray-50 dark:bg-dark-bg border-t border-gray-100 dark:border-dark-border flex gap-4">
               <button 
                 onClick={() => setSelectedPesticide(null)}
                 className="flex-1 py-4 bg-white dark:bg-dark-surface border-2 border-gray-200 dark:border-dark-border text-gray-500 dark:text-dark-muted rounded-2xl font-bold uppercase text-xs tracking-widest hover:bg-gray-100 dark:hover:bg-dark-bg transition-all"
               >
                 Close Guide
               </button>
               <button 
                 onClick={() => window.open(`https://www.google.com/search?q=${encodeURIComponent(selectedPesticide + " safety data sheet MSDS")}`, '_blank')}
                 className="flex-1 py-4 bg-leaf text-white rounded-2xl font-black uppercase text-xs tracking-widest shadow-lg shadow-leaf/20 hover:scale-[1.02] active:scale-[0.98] transition-all"
               >
                 Official Safety Sheet
               </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );

  const PesticideImage = ({ name }: { name: string, key?: any }) => {
    const query = name.replace(/\[\[|\]\]/g, '').trim();
    const [imgError, setImgError] = useState(false);
    
    const dealerInstructions = {
        'English': 'Pharmacist/Dealer Note:',
        'Hindi': 'दुकानदार के लिए नोट:',
        'Telugu': 'దుకాణదారుని గమనిక:',
        'Spanish': 'Nota del distribuidor:',
        'French': 'Note du revendeur:'
    }[selectedLanguage] || 'Dealer Note:';

    return (
      <div className="mt-4 rounded-3xl overflow-hidden border-2 border-amber-500/20 shadow-2xl bg-white group animate-in zoom-in-95 duration-500 max-w-sm">
        <div className="bg-amber-50 px-4 py-3 flex items-center justify-between border-b border-amber-100">
          <div className="flex items-center gap-2">
            <div className="bg-amber-500 p-1 rounded-md">
              <ShieldCheck size={12} className="text-white" />
            </div>
            <span className="text-[10px] font-black text-amber-700 uppercase tracking-widest">Treatment Prescription</span>
          </div>
          <div className="flex items-center gap-1">
             <div className="w-1.5 h-1.5 bg-green-500 rounded-full animate-pulse" />
             <span className="text-[8px] font-bold text-green-600 uppercase">Expert Verified</span>
          </div>
        </div>
        <div className="relative group/img overflow-hidden h-48">
          <img 
            src={imgError ? `https://source.unsplash.com/800x600/?pesticide,bottle,${encodeURIComponent(query)}` : `https://images.unsplash.com/photo-1628352081506-83c43123ed6d?q=80&w=800&auto=format&fit=crop&feature=${query}`} 
            alt={query}
            className="w-full h-full object-cover group-hover/img:scale-110 transition-transform duration-700"
            onError={() => setImgError(true)}
          />
          <div className="absolute inset-x-0 bottom-0 p-4 bg-linear-to-t from-black/80 to-transparent">
             <p className="text-[9px] font-bold text-white/70 uppercase tracking-tighter mb-0.5">{dealerInstructions}</p>
             <h4 className="text-base font-black text-white leading-tight drop-shadow-lg">{query}</h4>
          </div>
        </div>
        <div className="p-3">
          <button 
            onClick={() => handlePesticideClick(query)}
            className="w-full flex items-center justify-center gap-2 py-3 bg-leaf text-white rounded-xl text-xs font-black uppercase tracking-widest shadow-lg shadow-leaf/20 hover:scale-[1.02] active:scale-[0.98] transition-all"
          >
            <Droplets size={16} /> VIEW DOSAGE & USAGE
          </button>
        </div>
        <div className="bg-gray-50 px-5 py-2 border-t border-gray-100">
           <p className="text-[8px] text-gray-400 font-bold uppercase text-center tracking-[0.3em]">Official AgBot Certificate</p>
        </div>
      </div>
    );
  };
  const compressImage = (base64: string): Promise<string> => {
    return new Promise((resolve) => {
      const img = new Image();
      img.src = base64;
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;
        const maxDim = 800; // Max dimension for document storage

        if (width > height) {
          if (width > maxDim) {
            height *= maxDim / width;
            width = maxDim;
          }
        } else {
          if (height > maxDim) {
            width *= maxDim / height;
            height = maxDim;
          }
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.6)); // High compression
      };
    });
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>, target: 'post' | 'chat') => {
    const file = e.target.files?.[0];
    if (file) {
      const isVideo = file.type.startsWith('video/');
      const maxSize = isVideo ? 10 * 1024 * 1024 : 5 * 1024 * 1024; // 10MB for video, 5MB for image
      
      if (file.size > maxSize) {
        alert(isVideo ? "Video too large. Please select a video under 10MB." : "Image too large. Please select an image under 5MB.");
        return;
      }

      const reader = new FileReader();
      reader.onloadend = async () => {
        if (isVideo) {
          if (target === 'chat') setChatVideo(reader.result as string);
          // Posts currently only support images based on other parts of UI
        } else {
          const compressed = await compressImage(reader.result as string);
          if (target === 'post') setSelectedImage(compressed);
          else setChatImage(compressed);
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const handlePost = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!user) return signInWithGoogle();

    const formData = new FormData(e.currentTarget);
    const content = formData.get('content') as string;
    const cropType = formData.get('cropType') as string;

    if (!content.trim() && !selectedImage) return;

    try {
      setLoading(true);
      await addDoc(collection(db, 'posts'), {
        userId: user.uid,
        authorName: user.displayName || 'Farmer',
        content,
        cropType: cropType || 'General',
        imageUrl: selectedImage || null,
        createdAt: serverTimestamp()
      });
      e.currentTarget.reset();
      setSelectedImage(null);
    } catch (error) {
      console.error("Post Error:", error);
      handleFirestoreError(error, OperationType.CREATE, 'posts');
    } finally {
      setLoading(false);
    }
  };

  const handleShare = (postId: string) => {
    const url = `${window.location.origin}${window.location.pathname}?post=${postId}`;
    if (navigator.share) {
      navigator.share({
        title: 'AgriLink | Farmer Social Network',
        text: 'Check out this agricultural update on AgriLink!',
        url: url,
      }).catch(() => {
        // Fallback if share is cancelled or fails
        navigator.clipboard.writeText(url).then(() => {
          setSharedPostId(postId);
          setTimeout(() => setSharedPostId(null), 2000);
        });
      });
    } else {
      navigator.clipboard.writeText(url).then(() => {
        setSharedPostId(postId);
        setTimeout(() => setSharedPostId(null), 2000);
      });
    }
  };

  const handleUpdateProfile = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!user) return;
    const formData = new FormData(e.currentTarget);
    const bio = formData.get('bio') as string;
    const location = formData.get('location') as string;
    const displayName = formData.get('displayName') as string;
    const farmSize = formData.get('farmSize') as string;
    const primaryCrops = formData.get('primaryCrops') as string;
    const experience = formData.get('experience') as string;

    try {
      setLoading(true);
      await setDoc(doc(db, 'users', user.uid), {
        uid: user.uid,
        displayName: displayName || user.displayName || 'Farmer',
        bio: bio || '',
        location: location || '',
        farmSize: farmSize || '',
        primaryCrops: primaryCrops || '',
        experience: experience || '',
        updatedAt: serverTimestamp()
      }, { merge: true });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${user.uid}`);
    } finally {
      setLoading(false);
      setIsEditingProfile(false);
    }
  };

  const handleAiChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((!aiMessage.trim() && !chatImage && !chatVideo) || isAiTyping) return;
    if (!user) return signInWithGoogle();

    const displayMsg = aiMessage || (chatImage ? (LANG_VOICES[selectedLanguage as keyof typeof LANG_VOICES]?.search || "Analyze this crop image") : (chatVideo ? "Analyze this crop video" : ""));
    const userMessage: ChatMessage = { 
      role: 'user' as const, 
      text: displayMsg,
      image: chatImage || undefined,
      video: chatVideo || undefined
    };
    const newHistory = [...aiHistory, userMessage];
    setAiHistory(newHistory);
    setAiMessage('');
    const currentChatImage = chatImage;
    const currentChatVideo = chatVideo;
    setChatImage(null);
    setChatVideo(null);
    setIsAiTyping(true);

    const advice = await getAgriculturalAdvice(displayMsg, aiHistory, currentChatImage || undefined, currentChatVideo || undefined, selectedLanguage, profileData || undefined);
    const modelMessage = { role: 'model' as const, text: advice };
    const updatedHistory = [...newHistory, modelMessage];
    setAiHistory(updatedHistory);
    setIsAiTyping(false);

    // Persist chat to Firebase
    try {
      const q = query(collection(db, 'consultations'), where('userId', '==', user.uid));
      const snapshot = await getDocs(q);
      if (snapshot.empty) {
        await addDoc(collection(db, 'consultations'), {
          userId: user.uid,
          messages: updatedHistory,
          lastUpdated: serverTimestamp()
        });
      } else {
        await updateDoc(doc(db, 'consultations', snapshot.docs[0].id), {
          messages: updatedHistory,
          lastUpdated: serverTimestamp()
        });
      }
    } catch (error) {
      console.error("Chat sync error:", error);
    }
  };

  return (
    <div className="min-h-screen bg-[#F9FAFB] dark:bg-dark-bg font-sans text-gray-900 dark:text-dark-text pb-24 transition-colors duration-300">
      {/* Language Selection Overlay */}
      {showLanguageOverlay && (
        <motion.div 
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="fixed inset-0 z-[100] bg-earth/95 flex items-center justify-center p-6 backdrop-blur-sm"
        >
          <motion.div 
            initial={{ scale: 0.9, y: 20 }}
            animate={{ scale: 1, y: 0 }}
            className="bg-white rounded-[40px] p-8 w-full max-w-sm shadow-2xl space-y-8"
          >
            <div className="text-center space-y-2">
              <div className="bg-leaf/10 w-16 h-16 rounded-3xl flex items-center justify-center mx-auto mb-4">
                <Languages size={32} className="text-leaf" />
              </div>
              <h2 className="text-2xl font-black text-gray-900 tracking-tight">Choose Language</h2>
              <p className="text-sm text-gray-500 font-medium font-mono uppercase tracking-widest">భాషను ఎంచుకోండి • भाषा चुनें</p>
            </div>

            <div className="grid grid-cols-1 gap-4">
              {[
                { id: 'English', label: 'English', sub: 'Modern Interface' },
                { id: 'Telugu', label: 'తెలుగు', sub: 'Telugu Script' },
                { id: 'Hindi', label: 'हिन्दी', sub: 'Hindi Script' }
              ].map((lang) => (
                <button
                  key={lang.id}
                  onClick={() => handleLanguageSelect(lang.id)}
                  className="group relative bg-gray-50 hover:bg-leaf transition-all duration-300 p-6 rounded-3xl text-left border border-gray-100 hover:border-leaf shadow-sm hover:shadow-leaf/20 overflow-hidden"
                >
                  <div className="relative z-10">
                    <span className="block text-xl font-bold text-gray-900 group-hover:text-white transition-colors">{lang.label}</span>
                    <span className="block text-xs font-medium text-gray-400 group-hover:text-white/70 tracking-wide uppercase mt-1">{lang.sub}</span>
                  </div>
                  <div className="absolute right-6 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 -translate-x-4 group-hover:translate-x-0 transition-all">
                    <ArrowRight size={24} className="text-white" />
                  </div>
                </button>
              ))}
            </div>

            <p className="text-[10px] text-center text-gray-400 font-bold uppercase tracking-[0.2em]">
              AgriLink Personalization System
            </p>
          </motion.div>
        </motion.div>
      )}

      {/* Video Recorder Overlay */}
      <AnimatePresence>
        {showRecorder && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[100] bg-black/95 backdrop-blur-md flex flex-col items-center justify-center p-4"
          >
            <div className="absolute top-0 left-0 w-full p-6 flex justify-between items-center bg-linear-to-b from-black/50 to-transparent">
              <div className="flex items-center gap-3">
                <div className={`flex items-center gap-2 px-3 py-1.5 rounded-full bg-black/40 border border-white/10 backdrop-blur-sm transition-opacity duration-300 ${isRecordingVideo ? 'opacity-100' : 'opacity-0'}`}>
                  <div className="w-2.5 h-2.5 bg-red-500 rounded-full animate-pulse shadow-[0_0_8px_rgba(239,68,68,0.8)]" />
                  <span className="text-white text-[10px] font-bold uppercase tracking-[0.2em]">REC</span>
                </div>
              </div>
              <button 
                id="close-recorder-btn"
                onClick={() => {
                  stopRecording();
                  setShowRecorder(false);
                }}
                className="text-white/70 p-2 hover:text-white hover:bg-white/10 rounded-full transition-all duration-300"
              >
                <X size={28} />
              </button>
            </div>
            
            <motion.div 
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className="w-full max-w-2xl aspect-video bg-gray-900 rounded-[2rem] overflow-hidden shadow-[0_32px_64px_-16px_rgba(0,0,0,0.6)] border border-white/10 relative group"
            >
              <video 
                ref={videoRef} 
                autoPlay 
                muted 
                playsInline 
                className="w-full h-full object-cover grayscale-[0.2] contrast-[1.1]"
              />
              <div className="absolute inset-0 pointer-events-none border-[12px] border-white/5 rounded-[2rem]" />
              
              {!isRecordingVideo && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/20 backdrop-blur-[2px]">
                   <p className="text-white font-medium text-lg tracking-tight drop-shadow-md">Ready to record crop issues</p>
                   <p className="text-white/60 text-sm mt-1">Short clips help AgBot diagnose better</p>
                </div>
              )}
            </motion.div>

            <div className="mt-12 flex flex-col items-center gap-6">
              <div className="flex items-center gap-8">
                {!isRecordingVideo ? (
                  <button 
                    id="start-recording-btn"
                    onClick={startRecording}
                    className="group relative flex items-center justify-center"
                  >
                    <div className="absolute inset-0 bg-red-500/20 rounded-full blur-xl group-hover:bg-red-500/40 transition-all duration-500" />
                    <div className="w-20 h-20 bg-white rounded-full flex items-center justify-center hover:scale-105 active:scale-95 transition-transform shadow-2xl relative z-10">
                      <div className="w-16 h-16 border-[3px] border-gray-100 rounded-full flex items-center justify-center">
                        <div className="w-10 h-10 bg-red-500 rounded-full shadow-inner" />
                      </div>
                    </div>
                  </button>
                ) : (
                  <button 
                    id="stop-recording-btn"
                    onClick={stopRecording}
                    className="relative flex items-center justify-center"
                  >
                    <div className="absolute inset-0 bg-white/20 rounded-full blur-xl animate-pulse" />
                    <div className="w-20 h-20 bg-white rounded-full flex items-center justify-center hover:scale-105 active:scale-95 transition-transform shadow-2xl relative z-10">
                       <div className="w-16 h-16 border-[3px] border-gray-100 rounded-full flex items-center justify-center">
                        <div className="w-8 h-8 bg-black rounded-lg shadow-inner" />
                      </div>
                    </div>
                  </button>
                )}
              </div>
              
              <div className="flex flex-col items-center gap-1">
                <p className="text-white font-semibold text-base tracking-wide">
                  {isRecordingVideo ? "Recording..." : "Start Recording"}
                </p>
                <p className="text-white/40 text-xs font-medium uppercase tracking-widest">
                  Maximum 10 Seconds
                </p>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Header */}
      <header className="sticky top-0 z-40 w-full bg-header text-white px-6 py-4 flex items-center justify-between shadow-lg">
        <div 
          className="flex items-center gap-2 cursor-pointer hover:opacity-80 transition-opacity"
          onClick={() => setActiveTab('feed')}
        >
          <div className="bg-leaf p-2 rounded-lg">
            <Sprout size={24} className="text-white" />
          </div>
          <span className="font-bold text-xl tracking-tight">AGRILINK</span>
        </div>
        <div className="flex items-center gap-2">
          <button 
            onClick={() => setDarkMode(!darkMode)}
            className="p-2 rounded-lg hover:bg-white/10 transition-colors"
            title={darkMode ? "Switch to light mode" : "Switch to dark mode"}
          >
            {darkMode ? <Sun size={20} /> : <Moon size={20} />}
          </button>
          {user ? (
            <div className="flex items-center gap-3">
             <img src={user.photoURL || ''} className="h-8 w-8 rounded-full ring-2 ring-leaf" alt="" />
             <button onClick={() => signOut(auth)} className="text-white/60 hover:text-white transition-colors">
               <LogOut size={18} />
             </button>
          </div>
        ) : (
          <button 
            onClick={signInWithGoogle}
            className="bg-leaf px-4 py-2 rounded-full text-xs font-bold hover:bg-leaf/80 transition-colors"
          >
            JOIN COMMUNITY
          </button>
        )}
        </div>
      </header>

      <PesticideModal />

      <main className="max-w-5xl mx-auto px-4 py-6 md:py-10">
        <AnimatePresence mode="wait">
          {activeTab === 'feed' && (
            <motion.div
              key="feed"
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 20 }}
              className="grid grid-cols-1 lg:grid-cols-12 gap-8"
            >
              <div className="lg:col-span-8 space-y-6">
                {/* Post Composer */}
                <div className="bg-white dark:bg-dark-surface rounded-2xl shadow-sm border border-gray-100 dark:border-dark-border p-4 transition-colors">
                <form onSubmit={handlePost} className="space-y-4">
                  <textarea 
                    name="content"
                    placeholder="What's happening in your fields? (e.g., 'Noticed some spots on my tomatoes...')"
                    className="w-full bg-gray-50 dark:bg-dark-bg rounded-xl p-4 text-sm outline-none focus:ring-2 ring-leaf/20 dark:text-dark-text transition-all resize-none"
                    rows={3}
                  />
                  
                  {selectedImage && (
                    <div className="relative inline-block mt-2">
                       <img src={selectedImage} className="h-32 w-32 rounded-xl object-cover border-2 border-leaf/20" alt="Selected" />
                       <button 
                         type="button" 
                         onClick={() => setSelectedImage(null)}
                         className="absolute -top-2 -right-2 bg-red-500 text-white rounded-full p-1 shadow-lg"
                       >
                         <Plus className="rotate-45" size={12} />
                       </button>
                    </div>
                  )}

                  <div className="flex items-center justify-between">
                    <div className="flex gap-2">
                       <select name="cropType" className="text-xs bg-gray-100 dark:bg-dark-bg px-3 py-2 rounded-lg outline-none font-medium text-gray-600 dark:text-dark-muted border-none transition-all focus:ring-2 ring-leaf/20">
                        <option value="">Crop Type</option>
                        <option value="Wheat">Wheat</option>
                        <option value="Rice">Rice</option>
                        <option value="Corn">Corn</option>
                        <option value="Tomato">Tomato</option>
                      </select>
                      <input 
                        type="file" 
                        ref={fileInputRef} 
                        className="hidden" 
                        accept="image/*" 
                        onChange={(e) => handleFileChange(e, 'post')} 
                      />
                      <button 
                        type="button" 
                        onClick={() => fileInputRef.current?.click()}
                        className={`p-2 rounded-lg transition-colors ${selectedImage ? 'bg-leaf/10 text-leaf' : 'text-gray-400 dark:text-dark-muted hover:text-leaf hover:bg-leaf/5 dark:hover:bg-leaf/10'}`}
                      >
                        <Camera size={20} />
                      </button>
                    </div>
                    <button type="submit" className="bg-leaf text-white px-6 py-2 rounded-xl text-sm font-bold flex items-center gap-2 shadow-md shadow-leaf/20 hover:scale-105 active:scale-95 transition-all">
                      POST <Send size={14} />
                    </button>
                  </div>
                </form>
              </div>

              {/* Feed Content */}
              {loading ? (
                <div className="flex justify-center py-12">
                   <Sprout size={32} className="animate-bounce text-leaf" />
                </div>
              ) : (
                posts.map((post, i) => (
                  <motion.div 
                    key={post.id}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: i * 0.05 }}
                    className="bg-white dark:bg-dark-surface rounded-2xl shadow-sm border border-gray-100 dark:border-dark-border overflow-hidden transition-colors"
                  >
                    <div className="p-4 flex items-center gap-3">
                      <div className="h-10 w-10 bg-leaf/10 dark:bg-leaf/20 rounded-full flex items-center justify-center text-leaf font-bold">
                        {post.authorName[0]}
                      </div>
                      <div>
                        <h4 className="font-bold text-sm dark:text-dark-text">{post.authorName}</h4>
                        <span className="text-[10px] text-gray-400 dark:text-dark-muted uppercase tracking-wider font-bold">
                          {post.cropType || 'General'}
                        </span>
                      </div>
                    </div>
                    <div className="px-4 pb-4 space-y-3">
                      {post.imageUrl && (
                        <div className="relative rounded-xl overflow-hidden border border-gray-50 dark:border-dark-border">
                          <img src={post.imageUrl} className="w-full h-auto max-h-96 object-cover" alt="Farm" referrerPolicy="no-referrer" />
                        </div>
                      )}
                      <p className="text-sm leading-relaxed text-gray-700 dark:text-dark-muted whitespace-pre-wrap">{post.content}</p>
                    </div>
                    <div className="px-4 py-3 bg-gray-50/50 dark:bg-dark-bg/50 flex items-center justify-between border-t border-gray-100 dark:border-dark-border">
                      <button 
                        onClick={() => setShowComments(showComments === post.id ? null : post.id)}
                        className="flex items-center gap-1.5 text-xs font-bold text-gray-500 hover:text-leaf transition-colors"
                      >
                        <MessageSquare size={14} /> 
                        {comments[post.id]?.length || 0} REPLIES
                      </button>

                      <button 
                        onClick={() => handleShare(post.id)}
                        className={`flex items-center gap-1.5 text-xs font-bold transition-all ${sharedPostId === post.id ? 'text-leaf' : 'text-gray-500 hover:text-leaf'}`}
                      >
                        <Share2 size={14} className={sharedPostId === post.id ? 'animate-bounce' : ''} />
                        <span>{sharedPostId === post.id ? 'Copied!' : 'Share'}</span>
                      </button>

                      <button 
                        onClick={() => {
                          setAiMessage(`I saw a post about ${post.cropType || 'crops'}: "${post.content.substring(0, 50)}...". What advice do you have for this?`);
                          setActiveTab('ai');
                        }}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-leaf/5 text-[10px] text-leaf font-bold uppercase tracking-widest hover:bg-leaf/10 transition-colors"
                      >
                        <Bot size={12} /> Get AI Advice
                      </button>

                      <button 
                        onClick={() => handleAnalyzePost(post)}
                        disabled={isAnalyzingPost === post.id}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[10px] font-bold uppercase tracking-widest transition-all ${
                          postInsights[post.id] 
                          ? 'bg-amber-50 text-amber-600' 
                          : 'bg-amber-500 text-white hover:bg-amber-600 shadow-md shadow-amber-200'
                        }`}
                      >
                        {isAnalyzingPost === post.id ? (
                           <>
                             <Bot size={12} className="animate-spin" />
                             <span>Analyzing...</span>
                           </>
                        ) : (
                          <>
                            <TrendingUp size={12} />
                            <span>{postInsights[post.id] ? 'AI Insight Ready' : 'AI Analysis'}</span>
                          </>
                        )}
                      </button>
                    </div>

                    {/* AI Insights Display */}
                    <AnimatePresence>
                      {postInsights[post.id] && (
                        <motion.div 
                          initial={{ opacity: 0, scale: 0.98 }}
                          animate={{ opacity: 1, scale: 1 }}
                          className="px-4 pb-4"
                        >
                          <div className="bg-amber-50/50 dark:bg-amber-900/10 border border-amber-100 dark:border-amber-900/20 p-4 rounded-xl relative overflow-hidden">
                            <div className="absolute top-0 right-0 p-2">
                              <button onClick={() => setPostInsights(prev => {
                                const next = { ...prev };
                                delete next[post.id];
                                return next;
                              })}>
                                <Plus className="rotate-45 text-amber-400" size={14} />
                              </button>
                            </div>
                            <div className="flex items-center gap-2 mb-2">
                               <Bot size={14} className="text-amber-600" />
                               <span className="text-[10px] font-black text-amber-600 uppercase tracking-widest">AgBot Insight</span>
                            </div>
                            <div className="text-xs text-amber-900 dark:text-amber-200 /80 leading-relaxed font-medium">
                              <Markdown>{postInsights[post.id]}</Markdown>
                            </div>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>

                    {/* Comments Section */}
                    <AnimatePresence>
                      {showComments === post.id && (
                        <motion.div 
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          className="bg-gray-50/30 overflow-hidden"
                        >
                          <div className="px-4 py-4 space-y-4 border-t border-gray-50">
                            {comments[post.id]?.map(comment => (
                              <div key={comment.id} className="flex gap-3">
                                <div className="h-6 w-6 bg-earth/10 rounded-full flex-shrink-0 flex items-center justify-center text-earth font-bold text-[10px]">
                                  {comment.authorName[0]}
                                </div>
                                <div className="flex-1 bg-white p-3 rounded-xl shadow-sm border border-gray-100">
                                  <div className="flex justify-between items-center mb-1">
                                    <span className="font-bold text-[11px]">{comment.authorName}</span>
                                    <span className="text-[9px] text-gray-300">JUST NOW</span>
                                  </div>
                                  <p className="text-xs text-gray-600 italic tracking-wide">"{comment.content}"</p>
                                </div>
                              </div>
                            ))}
                            
                            <form 
                              onSubmit={(e) => {
                                e.preventDefault();
                                const input = e.currentTarget.comment;
                                handleAddComment(post.id, input.value);
                                input.value = '';
                                e.currentTarget.reset();
                              }}
                              className="flex gap-2"
                            >
                               <input 
                                 name="comment"
                                 placeholder="Add a reply..."
                                 className="flex-1 bg-white border border-gray-100 rounded-lg px-3 py-2 text-xs outline-none focus:ring-1 ring-leaf/30"
                               />
                               <button type="submit" className="bg-leaf text-white p-2 rounded-lg">
                                 <Send size={12} />
                               </button>
                            </form>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </motion.div>
                ))
              )}
              </div>

              {/* Sidebar - Desktop Only */}
              <div className="hidden lg:block lg:col-span-4 space-y-6 transition-colors">
                <div className="bg-white dark:bg-dark-surface p-6 rounded-3xl shadow-sm border border-gray-100 dark:border-dark-border">
                  <h4 className="font-bold text-header dark:text-dark-text mb-4 flex items-center gap-2">
                    <TrendingUp size={18} className="text-leaf" /> COMMUNITY TRENDS
                  </h4>
                  <div className="space-y-4">
                    <div className="p-3 bg-gray-50 dark:bg-dark-bg/50 rounded-xl">
                      <p className="text-xs font-bold text-leaf uppercase mb-1">Top Topic</p>
                      <p className="text-sm font-medium dark:text-dark-text">Early Blight Prevention</p>
                    </div>
                    <div className="p-3 bg-gray-50 dark:bg-dark-bg/50 rounded-xl">
                      <p className="text-xs font-bold text-leaf uppercase mb-1">Active Region</p>
                      <p className="text-sm font-medium dark:text-dark-text">Andhra Pradesh Farmers</p>
                    </div>
                  </div>
                </div>

                {suggestedFarmers.length > 0 && (
                  <div className="bg-white dark:bg-dark-surface p-6 rounded-3xl shadow-sm border border-gray-100 dark:border-dark-border">
                    <h4 className="font-bold text-header dark:text-dark-text mb-4 flex items-center gap-2">
                       <Users size={18} className="text-leaf" /> SIMILAR FARMERS
                    </h4>
                    <div className="space-y-4">
                       {suggestedFarmers.map((farmer) => (
                         <div key={farmer.id} className="p-3 bg-gray-50 dark:bg-dark-bg/50 rounded-xl space-y-2">
                            <div className="flex items-center gap-3">
                              <div className="h-8 w-8 bg-leaf/10 rounded-full flex items-center justify-center text-leaf font-bold text-xs shrink-0">
                                {farmer.displayName?.[0] || 'F'}
                              </div>
                              <div className="flex-1 overflow-hidden">
                                <p className="text-sm font-bold truncate leading-tight">{farmer.displayName}</p>
                                <div className="flex flex-wrap gap-1 mt-1">
                                  {farmer.matchType?.location && (
                                    <span className="text-[8px] bg-sky-100 text-sky-700 px-1.5 py-0.5 rounded-full font-black uppercase tracking-tighter">Near You</span>
                                  )}
                                  {farmer.matchType?.crops && (
                                    <span className="text-[8px] bg-orange-100 text-orange-700 px-1.5 py-0.5 rounded-full font-black uppercase tracking-tighter">Same Crops</span>
                                  )}
                                </div>
                              </div>
                            </div>
                            
                            <div className="flex gap-2">
                              <button 
                                onClick={() => {
                                  const senderName = profileData?.displayName || user?.displayName || 'a fellow farmer';
                                  const message = `Namaste! I'm ${senderName} from ${profileData?.location || 'nearby'}. I noticed we both grow ${profileData?.primaryCrops || 'similar crops'}. I'd love to connect and share experiences!`;
                                  setAiMessage(`I want to send this message to ${farmer.displayName}: "${message}"`);
                                  setActiveTab('ai');
                                }}
                                className="flex-1 bg-leaf text-white text-[10px] font-black uppercase py-2 rounded-lg hover:bg-leaf/90 transition-all flex items-center justify-center gap-1.5 shadow-sm"
                              >
                                <MessageCircle size={12} /> Message
                              </button>
                              <button 
                                onClick={() => {
                                  setAiMessage(`Tell me more about ${farmer.displayName}'s farming techniques. They grow ${farmer.primaryCrops} in ${farmer.location}. How can I learn from them?`);
                                  setActiveTab('ai');
                                }}
                                className="px-3 bg-white border border-gray-200 text-gray-400 hover:text-leaf hover:border-leaf transition-all rounded-lg flex items-center justify-center"
                                title="View Profile Info via AI"
                              >
                                <Users size={12} />
                              </button>
                            </div>
                         </div>
                       ))}
                    </div>
                  </div>
                )}

                <div className="bg-leaf p-6 rounded-3xl text-white shadow-lg shadow-leaf/20">
                  <Bot size={32} className="mb-4 opacity-50" />
                  <h4 className="font-bold text-lg mb-2">Need Expert Help?</h4>
                  <p className="text-sm text-white/80 mb-4">Our AI can diagnose plant diseases from a simple photo.</p>
                  <button 
                    onClick={() => setActiveTab('ai')}
                    className="w-full bg-white text-leaf py-2 rounded-xl font-black text-xs uppercase hover:bg-gray-100 transition-colors"
                  >
                    Open AgriBot
                  </button>
                </div>
              </div>
            </motion.div>
          )}

          {activeTab === 'ai' && (
            <motion.div
              key="ai"
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 20 }}
              className="flex flex-col h-[70vh] bg-white dark:bg-dark-surface rounded-2xl shadow-sm border border-gray-100 dark:border-dark-border overflow-hidden transition-colors"
            >
              <div className="flex-1 bg-white dark:bg-dark-surface rounded-t-2xl shadow-sm border border-gray-100 dark:border-dark-border overflow-y-auto p-4 space-y-4">
                <div className="flex justify-between items-center bg-leaf/5 dark:bg-leaf/10 border border-leaf/10 dark:border-leaf/20 p-4 rounded-xl">
                  <div className="flex items-start gap-4">
                    <div className="bg-leaf p-2 rounded-lg">
                      <Bot size={20} className="text-white" />
                    </div>
                    <div>
                      <h4 className="font-bold text-sm text-leaf">AgriBot Expert</h4>
                      <p className="text-[10px] text-gray-500 dark:text-dark-muted mt-1 uppercase tracking-wider font-bold">Multi-Language Specialist</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="flex flex-col gap-1 items-end">
                      <span className="text-[9px] uppercase font-bold text-leaf/40 tracking-tighter">Voice Speed</span>
                      <div className="flex items-center gap-2 bg-white dark:bg-dark-bg border-2 border-leaf/10 px-2 py-1 rounded-lg">
                        <span className="text-[9px] font-bold text-leaf">{speakingRate}x</span>
                        <input 
                          type="range" 
                          min="0.5" 
                          max="2" 
                          step="0.1" 
                          value={speakingRate}
                          onChange={(e) => setSpeakingRate(parseFloat(e.target.value))}
                          className="w-16 h-1 bg-leaf/20 rounded-lg appearance-none cursor-pointer accent-leaf"
                        />
                      </div>
                    </div>
                    <div className="flex flex-col gap-1 items-end">
                      <span className="text-[9px] uppercase font-bold text-leaf/40 tracking-tighter">Field Language</span>
                      <select 
                        value={selectedLanguage}
                        onChange={(e) => handleLanguageSelect(e.target.value)}
                        className="text-[10px] bg-white dark:bg-dark-bg border-2 border-leaf/20 px-3 py-1.5 rounded-lg font-bold text-leaf outline-none shadow-sm focus:ring-2 ring-leaf/10 transition-all cursor-pointer"
                      >
                        <option value="English">🇬🇧 English</option>
                        <option value="Hindi">🇮🇳 हिंदी (Hindi)</option>
                        <option value="Telugu">🇮🇳 తెలుగు (Telugu)</option>
                        <option value="Spanish">🇪🇸 Español</option>
                        <option value="French">🇫🇷 Français</option>
                      </select>
                    </div>
                  </div>
                </div>

                {aiHistory.map((msg, i) => {
                  const pesticideTags = msg.text.match(/\[\[(.*?)\]\]/g);
                  
                  return (
                    <div key={i} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'} group`}>
                      <div className={`max-w-[85%] relative ${msg.role === 'user' ? 'text-right' : 'text-left'}`}>
                        <div className={`rounded-2xl px-4 py-3 text-sm shadow-sm ${
                          msg.role === 'user' 
                          ? 'bg-leaf text-white rounded-tr-none shadow-leaf/10' 
                          : 'bg-gray-100 dark:bg-dark-bg text-gray-800 dark:text-dark-text rounded-tl-none border border-gray-200 dark:border-dark-border'
                        }`}>
                          {msg.image && (
                            <img 
                              src={msg.image} 
                              className="mb-2 rounded-xl h-40 w-full object-cover border border-white/20" 
                              alt="Crop scan" 
                            />
                          )}
                          {msg.video && (
                            <video 
                              src={msg.video} 
                              className="mb-2 rounded-xl h-40 w-full object-cover border border-white/20" 
                              controls
                            />
                          )}
                          <div className="whitespace-pre-wrap">{msg.text.replace(/\[\[.*?\]\]/g, '')}</div>
                          
                          {pesticideTags && (
                            <div className="grid grid-cols-1 gap-2 mt-2">
                              {pesticideTags.map((tag, idx) => (
                                <PesticideImage key={idx} name={tag} />
                              ))}
                            </div>
                          )}

                          {msg.role === 'model' && (
                            <div className="flex items-center gap-2 mt-3">
                              <button 
                                onClick={() => speakAiResponse(msg.text, i)}
                                className={`flex items-center gap-2 px-3 py-1.5 rounded-xl transition-all font-bold text-[10px] uppercase tracking-wider ${
                                  isSpeaking === i 
                                  ? 'bg-leaf text-white shadow-lg shadow-leaf/20' 
                                  : 'bg-white/50 text-gray-500 hover:bg-leaf hover:text-white'
                                }`}
                              >
                                {isSpeaking === i ? (
                                  <>
                                    <Bot size={14} className="animate-pulse" />
                                    <span>{selectedLanguage === 'Hindi' ? 'सुनना बंद करें' : selectedLanguage === 'Telugu' ? 'వినడం ఆపు' : 'STOP LISTENING'}</span>
                                  </>
                                ) : (
                                  <>
                                    <Bot size={14} />
                                    <span>{selectedLanguage === 'Hindi' ? 'सलाह सुनें' : selectedLanguage === 'Telugu' ? 'సలహా వినండి' : 'LISTEN TO ADVICE'}</span>
                                  </>
                                )}
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
                {isAiTyping && (
                  <motion.div 
                    initial={{ opacity: 0, y: 10, scale: 0.95 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    className="flex justify-start items-end gap-3 mb-4"
                  >
                    <div className="relative group">
                      <div className="absolute -inset-1 bg-leaf/20 rounded-full blur group-hover:opacity-100 transition duration-1000 group-hover:duration-200 animate-pulse" />
                      <div className="relative w-10 h-10 rounded-full bg-white dark:bg-dark-surface border border-leaf/20 flex items-center justify-center shadow-lg">
                        <Bot size={20} className="text-leaf animate-bounce" />
                      </div>
                    </div>
                    <div className="bg-white dark:bg-dark-surface border border-gray-100 dark:border-dark-border rounded-2xl rounded-bl-none px-5 py-4 shadow-xl flex flex-col gap-2 relative overflow-hidden group">
                      <div className="absolute top-0 left-0 w-1 h-full bg-leaf opacity-50" />
                      <div className="flex gap-1.5 items-center">
                        <motion.span 
                          animate={{ scale: [1, 1.5, 1], opacity: [0.3, 1, 0.3] }}
                          transition={{ duration: 1.2, repeat: Infinity, delay: 0 }}
                          className="w-2 h-2 bg-leaf rounded-full shadow-[0_0_8px_rgba(34,197,94,0.5)]"
                        />
                        <motion.span 
                          animate={{ scale: [1, 1.5, 1], opacity: [0.3, 1, 0.3] }}
                          transition={{ duration: 1.2, repeat: Infinity, delay: 0.2 }}
                          className="w-2 h-2 bg-leaf rounded-full shadow-[0_0_8px_rgba(34,197,94,0.5)]"
                        />
                        <motion.span 
                          animate={{ scale: [1, 1.5, 1], opacity: [0.3, 1, 0.3] }}
                          transition={{ duration: 1.2, repeat: Infinity, delay: 0.4 }}
                          className="w-2 h-2 bg-leaf rounded-full shadow-[0_0_8px_rgba(34,197,94,0.5)]"
                        />
                      </div>
                      <div className="flex flex-col">
                        <span className="text-[11px] font-extrabold text-leaf uppercase tracking-[0.15em] leading-none mb-1">
                          AgBot Assistant
                        </span>
                        <span className="text-xs font-medium text-gray-500 dark:text-dark-muted animate-pulse">
                          {LANG_VOICES[selectedLanguage as keyof typeof LANG_VOICES]?.thinking || "Thinking..."}
                        </span>
                      </div>
                    </div>
                  </motion.div>
                )}
                <div ref={chatEndRef} />
              </div>
              <form onSubmit={handleAiChat} className="bg-white border-t border-gray-100 p-4 rounded-b-2xl shadow-md space-y-3">
                {chatImage && (
                  <div className="relative inline-block">
                    <img src={chatImage} className="h-20 w-20 rounded-lg object-cover" alt="Chat analysis" />
                    <button 
                      type="button" 
                      onClick={() => setChatImage(null)}
                      className="absolute -top-2 -right-2 bg-red-500 text-white rounded-full p-1"
                    >
                      <Plus className="rotate-45" size={10} />
                    </button>
                  </div>
                )}
                {chatVideo && (
                  <div className="relative inline-block ml-3 group">
                    <div className="absolute -inset-1 bg-leaf/20 rounded-2xl blur opacity-75 group-hover:opacity-100 transition duration-300" />
                    <video 
                      src={chatVideo} 
                      className="relative h-20 w-24 rounded-xl object-cover border-2 border-white dark:border-dark-bg shadow-sm" 
                      autoPlay 
                      loop 
                      muted 
                      playsInline 
                    />
                    <button 
                      type="button" 
                      onClick={() => setChatVideo(null)}
                      className="absolute -top-2 -right-2 bg-red-500 hover:bg-red-600 text-white rounded-full p-1.5 shadow-lg transform transition-transform hover:scale-110 active:scale-95 z-10"
                    >
                      <Plus className="rotate-45" size={12} />
                    </button>
                    <div className="absolute bottom-1 right-1 bg-black/60 backdrop-blur-xs rounded px-1 py-0.5 pointer-events-none">
                       <Video size={10} className="text-white" />
                    </div>
                  </div>
                )}
                <div className="flex gap-2 p-4 bg-gray-50/50 dark:bg-dark-bg/50 border-t border-gray-100 dark:border-dark-border transition-colors">
                  <input 
                    type="file" 
                    ref={chatFileInputRef} 
                    className="hidden" 
                    accept="image/*,video/*" 
                    onChange={(e) => handleFileChange(e, 'chat')} 
                  />
                  <button 
                    type="button"
                    onClick={() => chatFileInputRef.current?.click()}
                    className={`p-2 transition-colors ${chatImage ? 'text-leaf' : 'text-gray-400 dark:text-dark-muted hover:text-leaf'}`}
                  >
                    <Camera size={20} />
                  </button>
                  <button 
                    id="open-recorder-btn"
                    type="button"
                    onClick={() => setShowRecorder(true)}
                    className={`p-2 transition-colors ${chatVideo ? 'text-leaf' : 'text-gray-400 dark:text-dark-muted hover:text-leaf'}`}
                    title="Record Video"
                  >
                    <Video size={20} />
                  </button>
                  <button 
                    type="button"
                    onClick={startListening}
                    className={`p-2 transition-all rounded-full ${isListening ? 'bg-red-100 dark:bg-red-900/30 text-red-500 animate-pulse' : 'text-gray-400 dark:text-dark-muted hover:text-leaf'}`}
                    title={isListening ? "Listening..." : "Speak to AgBot"}
                  >
                    {isListening ? <MicOff size={20} /> : <Mic size={20} />}
                  </button>
                  <input 
                    type="text"
                    value={aiMessage}
                    onChange={(e) => setAiMessage(e.target.value)}
                    placeholder={isListening ? "Listening..." : (LANG_VOICES[selectedLanguage as keyof typeof LANG_VOICES]?.label || "Ask AgBot...")}
                    className={`flex-1 bg-white dark:bg-dark-bg dark:text-dark-text rounded-xl px-4 py-2 text-sm outline-none transition-all focus:ring-2 ring-leaf/20 ${isListening ? 'ring-2 ring-red-200 dark:ring-red-500/30 bg-red-50/30 dark:bg-red-900/10' : ''}`}
                  />
                  <button 
                    type="submit" 
                    disabled={isAiTyping}
                    className="bg-leaf text-white p-2 rounded-xl hover:scale-105 active:scale-95 disabled:opacity-50 transition-all"
                  >
                    <Send size={20} />
                  </button>
                </div>
              </form>
            </motion.div>
          )}

          {activeTab === 'knowledge' && (
            <motion.div
              key="knowledge"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="space-y-6 pb-4"
            >
              <div className="bg-leaf/10 border-2 border-leaf/20 p-6 rounded-3xl mb-8 relative overflow-hidden group transition-colors">
                 <div className="absolute top-0 right-0 p-4 opacity-10 group-hover:opacity-20 transition-opacity">
                    <Bot size={80} />
                 </div>
                 <div className="relative z-10">
                   <h3 className="font-bold text-leaf mb-4 flex items-center gap-2">
                      <TrendingUp size={24} /> SMART AGRI-INSIGHTS
                   </h3>
                   {isLoadingBriefing ? (
                     <div className="flex items-center gap-3 animate-pulse text-leaf/60">
                       <Bot size={20} className="animate-bounce" />
                       <span className="text-sm font-bold uppercase tracking-widest">Gathering real-time market data...</span>
                     </div>
                   ) : marketBriefing ? (
                     <motion.div 
                       initial={{ opacity: 0, y: 10 }}
                       animate={{ opacity: 1, y: 0 }}
                       className="bg-white/80 dark:bg-dark-surface/80 backdrop-blur-sm p-5 rounded-2xl text-sm leading-relaxed border border-leaf/10 dark:border-dark-border dark:text-dark-text shadow-sm"
                     >
                       <Markdown>{marketBriefing}</Markdown>
                       <div className="mt-4 pt-4 border-t border-leaf/10 flex justify-between items-center">
                          <span className="text-[10px] text-gray-400 font-bold uppercase tracking-widest">Powered by Google Search Grounding</span>
                          <button 
                            onClick={fetchMarketBriefing}
                            className="text-leaf hover:underline text-[10px] font-bold uppercase tracking-widest"
                          >
                            Refresh View
                          </button>
                       </div>
                     </motion.div>
                   ) : (
                     <button 
                       onClick={fetchMarketBriefing}
                       className="bg-leaf text-white px-8 py-3 rounded-2xl text-sm font-black uppercase tracking-widest shadow-xl shadow-leaf/20 hover:scale-102 active:scale-98 transition-all"
                     >
                       GENERATE REAL-TIME REPORT
                     </button>
                   )}
                 </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <KnowledgeItem 
                  title="Organic Pest Control" 
                  desc="Natural ways to protect your crops without expensive chemicals." 
                  content={`### Organic Pest Control Guide

Using organic methods helps maintain soil health and reduces costs. 

**1. Neem Oil Spray:**
Effective against aphids, mites, and whiteflies. Mix 10ml neem oil with 2ml liquid soap in 1 liter of water.

**2. Chili-Garlic Extract:**
Repels many sucking pests. Grind 50g chili and 50g garlic, soak in water for 24 hours, strain and spray.

**3. Biological Control:**
Encourage ladybugs and spiders. They are natural predators of crop-damaging pests.

**4. Sticky Traps:**
Use yellow sticky cards to monitor and catch flying insects like fruit flies.`}
                  icon={ShieldCheck} 
                />
                <KnowledgeItem 
                  title="Water Conservation" 
                  desc="Smart irrigation techniques to save water and keep soil healthy." 
                  content={`### Smart Irrigation & Water Conservation

Water is the most precious resource in farming. Here's how to use it efficiently:

**1. Drip Irrigation:**
Delivers water directly to the roots. Reduces evaporation by 70% compared to surface flooding.

**2. Mulching:**
Covering soil with dry grass or leaves retains moisture and suppresses weeds.

**3. Best Time to Water:**
Always water in the early morning or late evening to minimize evaporation.

**4. Rainwater Harvesting:**
Store rain from rooftops or fields in ponds to use during dry spells.`}
                  icon={Droplets} 
                />
                <KnowledgeItem 
                  title="Soil Health Tips" 
                  desc="How to test and improve your soil quality for better yields." 
                  content={`### Improving Soil Fertility

Healthy soil means healthy crops. Follow these steps:

**1. Crop Rotation:**
Never plant the same crop in the same spot twice. Rotate grains with legumes (lentils, beans) to fix nitrogen.

**2. Composting:**
Convert farm waste and cow dung into "Black Gold" (compost). It's better than urea.

**3. Cover Cropping:**
Plant green manure crops like dhaincha or sunn hemp and plow them back into the soil.

**4. Soil Testing:**
Test your soil every 2 years. Apply fertilizers only based on what the soil lacks.`}
                  icon={Sprout} 
                />
                <KnowledgeItem 
                  title="Modern Tools" 
                  desc="Affordable machinery and apps for small-scale farmers." 
                  content={`### Small-Scale Farm Mechanization

Modern technology is now affordable for small farms:

**1. Power Tillers:**
Versatile machines that can plow, seed, and even pump water. Easier to maintain than tractors.

**2. Precision Seeders:**
Ensures even spacing and depth, saving seed costs and improving germination rates.

**3. Weather Apps:**
Use the AgBot weather feature to plan your harvest and pesticide sprays according to the forecast.

**4. Portable Soil Testers:**
Handheld devices that give instant feedback on moisture and pH levels.`}
                  icon={Wrench} 
                />
              </div>

              {/* Knowledge Modal */}
              <AnimatePresence>
                {selectedKnowledge && (
                  <motion.div 
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
                  >
                    <motion.div 
                      initial={{ scale: 0.9, opacity: 0, y: 20 }}
                      animate={{ scale: 1, opacity: 1, y: 0 }}
                      exit={{ scale: 0.9, opacity: 0, y: 20 }}
                      className="bg-white dark:bg-dark-surface w-full max-w-2xl max-h-[80vh] overflow-y-auto rounded-[2.5rem] shadow-2xl relative"
                    >
                      <div className="sticky top-0 right-0 p-6 flex justify-end bg-linear-to-b from-white dark:from-dark-surface to-transparent z-10 pointer-events-none">
                         <button 
                           onClick={() => setSelectedKnowledge(null)}
                           className="bg-white/80 dark:bg-dark-bg/80 backdrop-blur-md p-2 rounded-full shadow-lg border border-gray-100 dark:border-dark-border hover:bg-red-50 hover:text-red-500 transition-all pointer-events-auto"
                         >
                           <X size={24} />
                         </button>
                      </div>

                      <div className="px-8 pb-10 -mt-12">
                        <div className="bg-leaf/10 w-20 h-20 rounded-3xl flex items-center justify-center text-leaf mb-6">
                           <selectedKnowledge.icon size={40} />
                        </div>
                        <h2 className="text-3xl font-black text-gray-900 dark:text-dark-text mb-2">{selectedKnowledge.title}</h2>
                        <p className="text-leaf font-bold text-sm uppercase tracking-widest mb-8">{selectedKnowledge.desc}</p>
                        
                        <div className="prose dark:prose-invert max-w-none prose-sm">
                           <div className="markdown-body">
                             <Markdown>{selectedKnowledge.content}</Markdown>
                           </div>
                        </div>

                        <div className="mt-10 pt-8 border-t border-gray-100 dark:border-dark-border flex flex-col sm:flex-row gap-4 items-center justify-between">
                           <p className="text-[10px] text-gray-400 font-bold uppercase tracking-[0.2em]">Validated by AgBot Agronomy Team</p>
                           <button 
                             onClick={() => {
                               setActiveTab('ai');
                               setAiMessage(`I want to learn more about ${selectedKnowledge.title}`);
                               setSelectedKnowledge(null);
                             }}
                             className="bg-leaf text-white px-6 py-3 rounded-2xl text-xs font-black uppercase tracking-widest flex items-center gap-2 hover:scale-105 active:scale-95 transition-all shadow-lg shadow-leaf/20"
                           >
                             <Bot size={16} /> Ask AI More Questions
                           </button>
                        </div>
                      </div>
                    </motion.div>
                  </motion.div>
                )}
              </AnimatePresence>
              
              <div className="bg-earth/5 border border-earth/10 p-6 rounded-3xl">
                 <h3 className="font-bold text-earth mb-4 flex items-center gap-2">
                    <TrendingUp size={20} /> FARMER MARKET TRENDS
                 </h3>
                 <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {[
                      { name: 'Wheat', trend: '+2.4%', up: true },
                      { name: 'Paddy', trend: '+1.8%', up: true },
                      { name: 'Maize', trend: '-0.5%', up: false },
                      { name: 'Cotton', trend: '+3.1%', up: true },
                      { name: 'Sugarcane', trend: '+0.2%', up: true },
                      { name: 'Soybeans', trend: '+2.4%', up: true },
                      { name: 'Groundnut', trend: '-1.2%', up: false },
                      { name: 'Mustard', trend: '+4.5%', up: true },
                      { name: 'Onion', trend: '+12.4%', up: true },
                      { name: 'Tomato', trend: '-8.1%', up: false },
                      { name: 'Potato', trend: '+0.9%', up: true },
                      { name: 'Chilly', trend: '+5.2%', up: true }
                    ].map(crop => (
                      <div key={crop.name} className="flex justify-between items-center bg-white dark:bg-dark-surface p-4 rounded-2xl shadow-sm border border-gray-100 dark:border-dark-border hover:border-leaf/30 transition-all">
                        <span className="font-bold text-sm text-gray-900 dark:text-dark-text">{crop.name}</span>
                        <div className={`flex items-center gap-1 font-black text-sm ${crop.up ? 'text-leaf' : 'text-red-500'}`}>
                          {crop.up ? <TrendingUp size={14} /> : <TrendingDown size={14} />}
                          {crop.trend}
                        </div>
                      </div>
                    ))}
                 </div>
              </div>
            </motion.div>
          )}

          {activeTab === 'profile' && (
            <motion.div
              key="profile"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="py-12"
            >
              {user ? (
                <div className="space-y-8">
                  <div className="text-center space-y-6">
                    <div className="relative inline-block">
                      <img src={user.photoURL || ''} className="h-32 w-32 rounded-full ring-4 ring-leaf/10 mx-auto" alt="" />
                      <div className="absolute bottom-0 right-0 bg-leaf p-2 rounded-full border-4 border-white shadow-lg">
                        <Leaf size={16} className="text-white" />
                      </div>
                    </div>
                    <div>
                      <h2 className="text-2xl font-bold text-header">{user.displayName}</h2>
                      <p className="text-gray-400 text-sm mt-1">Verified Community Farmer</p>
                      {profileData?.location && (
                        <div className="flex items-center justify-center gap-1 text-xs text-gray-500 mt-2">
                          <MapPin size={12} /> {profileData.location}
                        </div>
                      )}
                    </div>
                  </div>

                  {isEditingProfile ? (
                    <form onSubmit={handleUpdateProfile} className="bg-white p-6 rounded-3xl shadow-sm border border-gray-100 space-y-4 max-w-md mx-auto text-left">
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-gray-400 uppercase tracking-widest pl-1">Display Name</label>
                        <input 
                          name="displayName"
                          defaultValue={user.displayName || ''}
                          className="w-full bg-gray-50 rounded-xl px-4 py-2 text-sm outline-none focus:ring-2 ring-leaf/20"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-gray-400 uppercase tracking-widest pl-1">Bio</label>
                        <textarea 
                          name="bio"
                          defaultValue={profileData?.bio || ''}
                          placeholder="Tell us about your farm..."
                          className="w-full bg-gray-50 rounded-xl px-4 py-2 text-sm outline-none focus:ring-2 ring-leaf/20 h-24 resize-none"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-gray-400 uppercase tracking-widest pl-1">Location</label>
                        <input 
                          name="location"
                          defaultValue={profileData?.location || ''}
                          placeholder="e.g. Hyderabad, Telangana"
                          className="w-full bg-gray-50 rounded-xl px-4 py-2 text-sm outline-none focus:ring-2 ring-leaf/20"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-1">
                          <label className="text-[10px] font-bold text-gray-400 uppercase tracking-widest pl-1">Farm Size (Acres)</label>
                          <input 
                            name="farmSize"
                            defaultValue={profileData?.farmSize || ''}
                            placeholder="e.g. 5"
                            className="w-full bg-gray-50 rounded-xl px-4 py-2 text-sm outline-none focus:ring-2 ring-leaf/20"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[10px] font-bold text-gray-400 uppercase tracking-widest pl-1">Experience (Years)</label>
                          <input 
                            name="experience"
                            defaultValue={profileData?.experience || ''}
                            placeholder="e.g. 10"
                            className="w-full bg-gray-50 rounded-xl px-4 py-2 text-sm outline-none focus:ring-2 ring-leaf/20"
                          />
                        </div>
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-gray-400 uppercase tracking-widest pl-1">Primary Crops</label>
                        <input 
                          name="primaryCrops"
                          defaultValue={profileData?.primaryCrops || ''}
                          placeholder="e.g. Rice, Tomato, Chili"
                          className="w-full bg-gray-50 rounded-xl px-4 py-2 text-sm outline-none focus:ring-2 ring-leaf/20"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-gray-400 uppercase tracking-widest pl-1">Preferred Language</label>
                        <select 
                          value={selectedLanguage}
                          onChange={(e) => handleLanguageSelect(e.target.value)}
                          className="w-full bg-gray-50 rounded-xl px-4 py-2 text-sm outline-none focus:ring-2 ring-leaf/20 font-bold text-gray-700"
                        >
                          <option value="English">English</option>
                          <option value="Hindi">हिन्दी (Hindi)</option>
                          <option value="Telugu">తెలుగు (Telugu)</option>
                        </select>
                      </div>
                      <div className="flex gap-2 pt-2">
                        <button 
                          type="button"
                          onClick={() => setIsEditingProfile(false)}
                          className="flex-1 px-4 py-2 rounded-xl text-xs font-bold text-gray-500 bg-gray-100 hover:bg-gray-200 transition-colors"
                        >
                          CANCEL
                        </button>
                        <button 
                          type="submit"
                          className="flex-1 px-4 py-2 rounded-xl text-xs font-bold text-white bg-leaf shadow-md shadow-leaf/20 hover:scale-105 active:scale-95 transition-all"
                        >
                          {loading ? 'SAVING...' : 'SAVE CHANGES'}
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div className="space-y-6">
                      <div className="space-y-4 max-w-md mx-auto">
                        {profileData?.bio && (
                          <div className="bg-white p-6 rounded-3xl shadow-sm border border-gray-100">
                            <p className="text-sm text-gray-600 italic text-center">"{profileData.bio}"</p>
                          </div>
                        )}

                        <div className="bg-white p-4 rounded-3xl shadow-sm border border-gray-100 grid grid-cols-3 gap-2">
                           <div className="text-center p-2 border-r border-gray-50">
                              <span className="block text-xs font-black text-leaf uppercase tracking-tighter">Farm Size</span>
                              <span className="text-sm font-bold">{profileData?.farmSize || '-'} <span className="text-[10px] font-normal text-gray-400">Acres</span></span>
                           </div>
                           <div className="text-center p-2 border-r border-gray-50">
                              <span className="block text-xs font-black text-leaf uppercase tracking-tighter">Exp</span>
                              <span className="text-sm font-bold">{profileData?.experience || '-'} <span className="text-[10px] font-normal text-gray-400">Years</span></span>
                           </div>
                           <div className="text-center p-2">
                              <span className="block text-xs font-black text-leaf uppercase tracking-tighter">Crops</span>
                              <span className="text-[10px] font-bold block truncate" title={profileData?.primaryCrops}>{profileData?.primaryCrops || '-'}</span>
                           </div>
                        </div>
                      </div>
                      
                      <div className="text-center">
                        <button 
                          onClick={() => setIsEditingProfile(true)}
                          className="text-xs font-bold text-leaf border-2 border-leaf/20 px-6 py-2 rounded-full hover:bg-leaf hover:text-white transition-all"
                        >
                          EDIT PROFILE
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-4 max-w-sm mx-auto">
                        <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 flex flex-col items-center">
                          <span className="block font-bold text-3xl text-leaf">{posts.filter(p => p.userId === user.uid).length}</span>
                          <span className="text-[10px] uppercase font-bold text-gray-400 tracking-widest text-center">Contributions</span>
                        </div>
                        <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 flex flex-col items-center">
                          <span className="block font-bold text-3xl text-earth">12</span>
                          <span className="text-[10px] uppercase font-bold text-gray-400 tracking-widest text-center">Field Logs</span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="bg-white p-8 rounded-3xl shadow-lg border border-gray-100">
                   <div className="bg-leaf/5 w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-6">
                     <User size={32} className="text-leaf" />
                   </div>
                   <h3 className="text-xl font-bold mb-2">Farmer Portal</h3>
                   <p className="text-gray-500 text-sm mb-8">Sign in to share your harvests and track your field history with AI.</p>
                   <button 
                     onClick={signInWithGoogle}
                     className="bg-leaf text-white px-8 py-3 rounded-2xl font-bold hover:scale-105 active:scale-95 transition-transform"
                   >
                     SIGN IN WITH GOOGLE
                   </button>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* Navigation */}
      <nav className="fixed bottom-0 left-0 right-0 z-50 bg-white/80 dark:bg-dark-surface/80 backdrop-blur-xl border-t border-gray-100 dark:border-dark-border px-6 py-4 md:px-12 md:py-6 transition-colors">
        <div className="max-w-4xl mx-auto flex items-center justify-between">
          <button 
            onClick={() => setActiveTab('feed')}
            className={`flex flex-col items-center gap-1 transition-all hover:scale-110 active:scale-95 ${activeTab === 'feed' ? 'text-leaf' : 'text-gray-300 dark:text-dark-muted'}`}
          >
            <Users size={24} className="md:w-7 md:h-7" />
            <span className="text-[9px] md:text-[10px] font-bold uppercase tracking-widest">Village</span>
          </button>
          
          <button 
            onClick={() => setActiveTab('ai')}
            className={`flex flex-col items-center gap-1 transition-all -translate-y-4 md:-translate-y-6 ${activeTab === 'ai' ? 'text-leaf' : 'text-gray-300 dark:text-dark-muted'}`}
          >
            <div className={`p-4 md:p-5 rounded-full shadow-lg transition-all ${activeTab === 'ai' ? 'bg-leaf text-white scale-110 shadow-leaf/30' : 'bg-gray-100 dark:bg-dark-bg text-gray-400 hover:bg-gray-200 dark:hover:bg-dark-surface'}`}>
              <Bot size={28} className="md:w-9 md:h-9" />
            </div>
            <span className="text-[9px] md:text-[10px] font-bold uppercase tracking-widest mt-1">AgriBot</span>
          </button>

          <button 
            onClick={() => setActiveTab('knowledge')}
            className={`flex flex-col items-center gap-1 transition-all hover:scale-110 active:scale-95 ${activeTab === 'knowledge' ? 'text-leaf' : 'text-gray-300 dark:text-dark-muted'}`}
          >
            <Search size={24} className="md:w-7 md:h-7" />
            <span className="text-[9px] md:text-[10px] font-bold uppercase tracking-widest">Library</span>
          </button>

          <button 
            onClick={() => setActiveTab('profile')}
            className={`flex flex-col items-center gap-1 transition-all hover:scale-110 active:scale-95 ${activeTab === 'profile' ? 'text-leaf' : 'text-gray-300 dark:text-dark-muted'}`}
          >
            <User size={24} className="md:w-7 md:h-7" />
            <span className="text-[9px] md:text-[10px] font-bold uppercase tracking-widest">Farmer</span>
          </button>
        </div>
      </nav>
    </div>
  );
}
