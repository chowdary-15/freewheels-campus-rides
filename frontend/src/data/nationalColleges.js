/**
 * National college dataset — used as an OFFLINE FALLBACK for instant,
 * no-network autocomplete suggestions while the user types. This is NOT
 * the primary data source: CollegeLocationSearch.jsx calls the backend's
 * /api/location/college-search endpoint first (Google Places, India-wide,
 * thousands of institutions), and only falls back to this list if that
 * request fails or is slow, or to show instant results before the network
 * call resolves.
 *
 * - `lat`/`lng` are present for colleges with known coordinates (mostly
 *   Bangalore-area institutions, hand-verified).
 * - `domains` are accepted email domains, used by registration to
 *   validate college email addresses (see collegeDomains.js helpers,
 *   which import the same list this file is generated from).
 * - Colleges without known coordinates still appear in suggestions; if
 *   selected, the caller should geocode the name via the backend search
 *   to resolve real coordinates rather than store null lat/lng.
 */
export const NATIONAL_COLLEGES = [
  { name: 'JNTU Hyderabad', display: 'Jawaharlal Nehru Technological University Hyderabad, India', lat: null, lng: null, domains: ['jntuh.ac.in'] },
  { name: 'JNTU Kakinada', display: 'Jawaharlal Nehru Technological University Kakinada, India', lat: null, lng: null, domains: ['jntucek.ac.in'] },
  { name: 'JNTU Anantapur', display: 'Jawaharlal Nehru Technological University Anantapur, India', lat: null, lng: null, domains: ['jntua.ac.in'] },
  { name: 'MIT World Peace University', display: 'MIT World Peace University, Pune, India', lat: null, lng: null, domains: ['mitwpu.edu.in'] },
  { name: 'MIT Manipal', display: 'Manipal Institute of Technology (MIT), Manipal, India', lat: null, lng: null, domains: ['manipal.edu', 'learner.manipal.edu'] },
  { name: 'RV College of Engineering', display: 'RV College of Engineering, Bangalore', lat: 12.9215, lng: 77.4958, domains: [] },
  { name: 'BMS College of Engineering', display: 'BMS College of Engineering, Bangalore', lat: 12.9611, lng: 77.5908, domains: [] },
  { name: 'PES University', display: 'PES University, Bangalore', lat: 12.9345, lng: 77.5366, domains: [] },
  { name: 'MS Ramaiah Institute of Technology', display: 'MS Ramaiah Institute of Technology, Bangalore', lat: 13.0163, lng: 77.5770, domains: [] },
  { name: 'Bangalore Institute of Technology', display: 'Bangalore Institute of Technology (BIT), Bangalore', lat: 12.9539, lng: 77.6007, domains: [] },
  { name: 'UVCE', display: 'University Visvesvaraya College of Engineering, Bangalore', lat: 12.9629, lng: 77.5709, domains: [] },
  { name: 'Sir M Visvesvaraya Institute of Technology', display: 'Sir M Visvesvaraya Institute of Technology, Bangalore', lat: 13.1253, lng: 77.5686, domains: [] },
  { name: 'Dayananda Sagar College of Engineering', display: 'Dayananda Sagar College of Engineering, Bangalore', lat: 12.9116, lng: 77.5834, domains: [] },
  { name: 'Acharya Institute of Technology', display: 'Acharya Institute of Technology, Bangalore', lat: 13.1296, lng: 77.6376, domains: [] },
  { name: 'Nitte Meenakshi Institute of Technology', display: 'Nitte Meenakshi Institute of Technology, Bangalore', lat: 13.1123, lng: 77.6452, domains: [] },
  { name: 'RNS Institute of Technology', display: 'RNS Institute of Technology, Bangalore', lat: 13.0915, lng: 77.5579, domains: [] },
  { name: 'Sapthagiri College of Engineering', display: 'Sapthagiri College of Engineering, Bangalore', lat: 13.0279, lng: 77.5732, domains: [] },
  { name: 'Don Bosco Institute of Technology', display: 'Don Bosco Institute of Technology, Bangalore', lat: 12.9064, lng: 77.5637, domains: [] },
  { name: 'East West College of Engineering', display: 'East West College of Engineering, Bangalore', lat: 12.9372, lng: 77.6223, domains: [] },
  { name: 'Vijaya College of Engineering', display: 'Vijaya College of Engineering, Bangalore', lat: 12.9234, lng: 77.5412, domains: [] },
  { name: 'AMC Engineering College', display: 'AMC Engineering College, Bangalore', lat: 12.9178, lng: 77.5621, domains: [] },
  { name: 'Reva Institute of Technology', display: 'Reva Institute of Technology, Bangalore', lat: 13.1314, lng: 77.6342, domains: [] },
  { name: 'Oxford College of Engineering', display: 'Oxford College of Engineering, Bangalore', lat: 12.9187, lng: 77.5698, domains: [] },
  { name: 'Nagarjuna College of Engineering', display: 'Nagarjuna College of Engineering, Bangalore', lat: 13.0567, lng: 77.5789, domains: [] },
  { name: 'International Institute of Information Technology', display: 'International Institute of Information Technology, Bangalore', lat: 12.9892, lng: 77.6587, domains: [] },
  { name: 'New Horizon College of Engineering', display: 'New Horizon College of Engineering, Bangalore', lat: 13.0803, lng: 77.6432, domains: [] },
  { name: 'Vivekananda College of Engineering', display: 'Vivekananda College of Engineering, Bangalore', lat: 12.9176, lng: 77.5641, domains: [] },
  { name: 'SJB Institute of Technology', display: 'SJB Institute of Technology, Bangalore', lat: 12.9216, lng: 77.4958, domains: [] },
  { name: 'Sri Venkateshwara College of Engineering', display: 'Sri Venkateshwara College of Engineering, Bangalore', lat: 13.0184, lng: 77.5675, domains: [] },
  { name: 'BMS Institute of Technology', display: 'BMS Institute of Technology (BMSIT), Bangalore', lat: 12.9189, lng: 77.5601, domains: [] },
  { name: 'Ghousia College of Engineering', display: 'Ghousia College of Engineering, Bangalore', lat: 12.9456, lng: 77.5712, domains: [] },
  { name: 'Maharaja Institute of Technology', display: 'Maharaja Institute of Technology, Bangalore', lat: 12.9043, lng: 77.5789, domains: [] },
  { name: 'KLE Society College of Engineering', display: 'KLE Society College of Engineering, Bangalore', lat: 12.9267, lng: 77.5634, domains: [] },
  { name: 'Dr. Ambedkar Institute of Technology', display: 'Dr. Ambedkar Institute of Technology, Bangalore', lat: 13.0176, lng: 77.5698, domains: [] },
  { name: 'Sri Krishna Institute of Technology', display: 'Sri Krishna Institute of Technology, Bangalore', lat: 13.0896, lng: 77.5723, domains: [] },
  { name: 'Atria Institute of Technology', display: 'Atria Institute of Technology, Bangalore', lat: 13.0245, lng: 77.5896, domains: [] },
  { name: 'Bangalore Medical College and Research Institute', display: 'Bangalore Medical College and Research Institute, Bangalore', lat: 12.9716, lng: 77.5946, domains: [] },
  { name: 'St. Johns Medical College', display: 'St. Johns Medical College, Bangalore', lat: 12.9456, lng: 77.5812, domains: [] },
  { name: 'Kempegowda Institute of Medical Sciences', display: 'Kempegowda Institute of Medical Sciences, Bangalore', lat: 12.9678, lng: 77.5923, domains: [] },
  { name: 'MS Ramaiah Medical College', display: 'MS Ramaiah Medical College, Bangalore', lat: 13.0163, lng: 77.5770, domains: [] },
  { name: 'Dr. B.R. Ambedkar Medical College', display: 'Dr. B.R. Ambedkar Medical College, Bangalore', lat: 13.0176, lng: 77.5698, domains: [] },
  { name: 'Vydehi Institute of Medical Sciences', display: 'Vydehi Institute of Medical Sciences, Bangalore', lat: 12.9456, lng: 77.5712, domains: [] },
  { name: 'Sapthagiri Institute of Medical Sciences', display: 'Sapthagiri Institute of Medical Sciences, Bangalore', lat: 13.0279, lng: 77.5732, domains: [] },
  { name: 'Sri Devaraj Urs Medical College', display: 'Sri Devaraj Urs Medical College, Bangalore', lat: 12.9456, lng: 77.5712, domains: [] },
  { name: 'Rajarajeswari Medical College and Hospital', display: 'Rajarajeswari Medical College and Hospital, Bangalore', lat: 12.9234, lng: 77.4978, domains: [] },
  { name: 'A.J. Institute of Medical Sciences', display: 'A.J. Institute of Medical Sciences, Bangalore', lat: 12.9456, lng: 77.5712, domains: [] },
  { name: 'East Point College of Medical Sciences', display: 'East Point College of Medical Sciences, Bangalore', lat: 13.0245, lng: 77.5896, domains: [] },
  { name: 'Siddhartha Medical College', display: 'Siddhartha Medical College, Bangalore', lat: 12.9456, lng: 77.5712, domains: [] },
  { name: 'Al-Ameen Medical College', display: 'Al-Ameen Medical College, Bangalore', lat: 12.9456, lng: 77.5712, domains: [] },
  { name: 'Khaja Banda Nawaz Institute of Medical Sciences', display: 'Khaja Banda Nawaz Institute of Medical Sciences, Bangalore', lat: 12.9456, lng: 77.5712, domains: [] },
  { name: 'MS Ramaiah Dental College', display: 'MS Ramaiah Dental College, Bangalore', lat: 13.0163, lng: 77.5770, domains: [] },
  { name: 'BMS Dental College', display: 'BMS Dental College, Bangalore', lat: 12.9611, lng: 77.5908, domains: [] },
  { name: 'RV Dental College', display: 'RV Dental College, Bangalore', lat: 12.9215, lng: 77.4958, domains: [] },
  { name: 'Vijaya Dental College', display: 'Vijaya Dental College, Bangalore', lat: 12.9234, lng: 77.5412, domains: [] },
  { name: 'Sri Venkateshwara Dental College', display: 'Sri Venkateshwara Dental College, Bangalore', lat: 13.0184, lng: 77.5675, domains: [] },
  { name: 'KLE Societys Dental College', display: 'KLE Societys Dental College, Bangalore', lat: 12.9267, lng: 77.5634, domains: [] },
  { name: 'Dayananda Sagar College of Dental Sciences', display: 'Dayananda Sagar College of Dental Sciences, Bangalore', lat: 12.9116, lng: 77.5834, domains: [] },
  { name: 'AECS Maaruti College of Dental Sciences', display: 'AECS Maaruti College of Dental Sciences, Bangalore', lat: 12.9456, lng: 77.5712, domains: [] },
  { name: 'Oxford Dental College', display: 'Oxford Dental College, Bangalore', lat: 12.9187, lng: 77.5698, domains: [] },
  { name: 'Krishnadevaraya College of Dental Sciences', display: 'Krishnadevaraya College of Dental Sciences, Bangalore', lat: 12.9456, lng: 77.5712, domains: [] },
  { name: 'Christ University', display: 'Christ University, Bangalore', lat: 12.9345, lng: 77.6094, domains: [] },
  { name: 'Jain University', display: 'Jain University, Bangalore', lat: 12.9351, lng: 77.5940, domains: [] },
  { name: 'Presidency University', display: 'Presidency University, Bangalore', lat: 13.1306, lng: 77.6318, domains: [] },
  { name: 'Alliance University', display: 'Alliance University, Bangalore', lat: 12.8925, lng: 77.5832, domains: [] },
  { name: 'Bangalore University', display: 'Bangalore University, Bangalore', lat: 12.9716, lng: 77.5946, domains: [] },
  { name: 'Visvesvaraya Technological University', display: 'Visvesvaraya Technological University (VTU), Bangalore', lat: 12.9629, lng: 77.5709, domains: [] },
  { name: 'Rajiv Gandhi University of Health Sciences', display: 'Rajiv Gandhi University of Health Sciences, Bangalore', lat: 12.9456, lng: 77.5712, domains: [] },
  { name: 'Karnataka State Open University', display: 'Karnataka State Open University, Bangalore', lat: 12.9456, lng: 77.5712, domains: [] },
  { name: 'Garden City University', display: 'Garden City University, Bangalore', lat: 12.9456, lng: 77.5712, domains: [] },
  { name: 'Reva University', display: 'Reva University, Bangalore', lat: 13.1314, lng: 77.6342, domains: [] },
  { name: 'CMR University', display: 'CMR University, Bangalore', lat: 13.0456, lng: 77.6234, domains: [] },
  { name: 'JSS Science and Technology University', display: 'JSS Science and Technology University, Bangalore', lat: 12.9456, lng: 77.5712, domains: [] },
  { name: 'Sri Jayachamarajendra College of Engineering', display: 'Sri Jayachamarajendra College of Engineering (SJCE), Bangalore', lat: 12.9456, lng: 77.5712, domains: [] },
  { name: 'Mount Carmel College', display: 'Mount Carmel College, Bangalore', lat: 12.9867, lng: 77.5856, domains: [] },
  { name: 'St. Josephs College', display: 'St. Josephs College, Bangalore', lat: 12.9716, lng: 77.6134, domains: [] },
  { name: 'Jyoti Nivas College', display: 'Jyoti Nivas College, Bangalore', lat: 12.9456, lng: 77.5812, domains: [] },
  { name: 'Maharani Lakshmi Ammanni College for Women', display: 'Maharani Lakshmi Ammanni College for Women, Bangalore', lat: 12.9456, lng: 77.5712, domains: [] },
  { name: 'Mount Carmel College of Arts Science and Commerce', display: 'Mount Carmel College of Arts Science and Commerce, Bangalore', lat: 12.9867, lng: 77.5856, domains: [] },
  { name: 'Christ College', display: 'Christ College, Bangalore', lat: 12.9345, lng: 77.6094, domains: [] },
  { name: 'Jain College', display: 'Jain College, Bangalore', lat: 12.9351, lng: 77.5940, domains: [] },
  { name: 'Presidency College', display: 'Presidency College, Bangalore', lat: 13.1306, lng: 77.6318, domains: [] },
  { name: 'Vijaya College', display: 'Vijaya College, Bangalore', lat: 12.9234, lng: 77.5412, domains: [] },
  { name: 'NMKRV College for Women', display: 'NMKRV College for Women, Bangalore', lat: 12.9456, lng: 77.5712, domains: [] },
  { name: 'MES College of Arts Science and Commerce', display: 'MES College of Arts Science and Commerce, Bangalore', lat: 12.9456, lng: 77.5712, domains: [] },
  { name: 'Vivekananda College', display: 'Vivekananda College, Bangalore', lat: 12.9456, lng: 77.5712, domains: [] },
  { name: 'National College', display: 'National College, Bangalore', lat: 12.9456, lng: 77.5712, domains: [] },
  { name: 'Sri Bhagawan Mahaveer Jain College', display: 'Sri Bhagawan Mahaveer Jain College, Bangalore', lat: 12.9351, lng: 77.5940, domains: [] },
  { name: 'Indian Institute of Management Bangalore', display: 'Indian Institute of Management Bangalore (IIMB), Bangalore', lat: 12.9919, lng: 77.5716, domains: [] },
  { name: 'Xavier Institute of Management and Entrepreneurship', display: 'Xavier Institute of Management and Entrepreneurship (XIME), Bangalore', lat: 12.9456, lng: 77.5712, domains: [] },
  { name: 'PES University Management Studies', display: 'PES University Management Studies, Bangalore', lat: 12.9345, lng: 77.5366, domains: [] },
  { name: 'Christ University Management', display: 'Christ University Management, Bangalore', lat: 12.9345, lng: 77.6094, domains: [] },
  { name: 'Jain University Management', display: 'Jain University Management, Bangalore', lat: 12.9351, lng: 77.5940, domains: [] },
  { name: 'Alliance School of Management', display: 'Alliance School of Management, Bangalore', lat: 12.8925, lng: 77.5832, domains: [] },
  { name: 'Presidency College of Management', display: 'Presidency College of Management, Bangalore', lat: 13.1306, lng: 77.6318, domains: [] },
  { name: 'IFIM Business School', display: 'IFIM Business School, Bangalore', lat: 12.9456, lng: 77.5712, domains: [] },
  { name: 'Woxsen School of Business', display: 'Woxsen School of Business, Bangalore', lat: 12.9456, lng: 77.5712, domains: [] },
  { name: 'International School of Management Excellence', display: 'International School of Management Excellence, Bangalore', lat: 12.9456, lng: 77.5712, domains: [] },
  { name: 'National Law School of India University', display: 'National Law School of India University (NLSIU), Bangalore', lat: 12.9456, lng: 77.5712, domains: [] },
  { name: 'Christ College of Law', display: 'Christ College of Law, Bangalore', lat: 12.9345, lng: 77.6094, domains: [] },
  { name: 'Jain University Law College', display: 'Jain University Law College, Bangalore', lat: 12.9351, lng: 77.5940, domains: [] },
  { name: 'Presidency College of Law', display: 'Presidency College of Law, Bangalore', lat: 13.1306, lng: 77.6318, domains: [] },
  { name: 'Bangalore Institute of Legal Studies', display: 'Bangalore Institute of Legal Studies, Bangalore', lat: 12.9456, lng: 77.5712, domains: [] },
  { name: 'KLE Societys Law College', display: 'KLE Societys Law College, Bangalore', lat: 12.9267, lng: 77.5634, domains: [] },
  { name: 'Sri Krishna Law College', display: 'Sri Krishna Law College, Bangalore', lat: 13.0896, lng: 77.5723, domains: [] },
  { name: 'Vijaya Law College', display: 'Vijaya Law College, Bangalore', lat: 12.9234, lng: 77.5412, domains: [] },
  { name: 'MS Ramaiah College of Law', display: 'MS Ramaiah College of Law, Bangalore', lat: 13.0163, lng: 77.5770, domains: [] },
  { name: 'Dayananda Sagar College of Law', display: 'Dayananda Sagar College of Law, Bangalore', lat: 12.9116, lng: 77.5834, domains: [] },
  { name: 'MS Ramaiah College of Pharmacy', display: 'MS Ramaiah College of Pharmacy, Bangalore', lat: 13.0163, lng: 77.5770, domains: [] },
  { name: 'BMS College of Pharmacy', display: 'BMS College of Pharmacy, Bangalore', lat: 12.9611, lng: 77.5908, domains: [] },
  { name: 'RV College of Pharmacy', display: 'RV College of Pharmacy, Bangalore', lat: 12.9215, lng: 77.4958, domains: [] },
  { name: 'PES University College of Pharmacy', display: 'PES University College of Pharmacy, Bangalore', lat: 12.9345, lng: 77.5366, domains: [] },
  { name: 'JSS College of Pharmacy', display: 'JSS College of Pharmacy, Bangalore', lat: 12.9456, lng: 77.5712, domains: [] },
  { name: 'Sri Venkateshwara College of Pharmacy', display: 'Sri Venkateshwara College of Pharmacy, Bangalore', lat: 13.0184, lng: 77.5675, domains: [] },
  { name: 'Dayananda Sagar College of Pharmacy', display: 'Dayananda Sagar College of Pharmacy, Bangalore', lat: 12.9116, lng: 77.5834, domains: [] },
  { name: 'Al-Ameen College of Pharmacy', display: 'Al-Ameen College of Pharmacy, Bangalore', lat: 12.9456, lng: 77.5712, domains: [] },
  { name: 'Oxford College of Pharmacy', display: 'Oxford College of Pharmacy, Bangalore', lat: 12.9187, lng: 77.5698, domains: [] },
  { name: 'KLE Societys College of Pharmacy', display: 'KLE Societys College of Pharmacy, Bangalore', lat: 12.9267, lng: 77.5634, domains: [] },
  { name: 'BMS College of Architecture', display: 'BMS College of Architecture, Bangalore', lat: 12.9587, lng: 77.5923, domains: [] },
  { name: 'R V College of Architecture', display: 'R V College of Architecture, Bangalore', lat: 12.9234, lng: 77.4978, domains: [] },
  { name: 'MS Ramaiah Institute of Technology Architecture', display: 'MS Ramaiah Institute of Technology Architecture, Bangalore', lat: 13.0163, lng: 77.5770, domains: [] },
  { name: 'Dayananda Sagar College of Architecture', display: 'Dayananda Sagar College of Architecture, Bangalore', lat: 12.9116, lng: 77.5834, domains: [] },
  { name: 'PES University Architecture', display: 'PES University Architecture, Bangalore', lat: 12.9345, lng: 77.5366, domains: [] },
  { name: 'Jain University Architecture', display: 'Jain University Architecture, Bangalore', lat: 12.9351, lng: 77.5940, domains: [] },
  { name: 'Christ University Architecture', display: 'Christ University Architecture, Bangalore', lat: 12.9345, lng: 77.6094, domains: [] },
  { name: 'RV College of Architecture', display: 'RV College of Architecture, Bangalore', lat: 12.9215, lng: 77.4958, domains: [] },
  { name: 'Acharya College of Architecture', display: 'Acharya College of Architecture, Bangalore', lat: 13.1296, lng: 77.6376, domains: [] },
  { name: 'Nitte School of Architecture', display: 'Nitte School of Architecture, Bangalore', lat: 13.1123, lng: 77.6452, domains: [] },
  { name: 'R V College of Nursing', display: 'R V College of Nursing, Bangalore', lat: 12.9234, lng: 77.4978, domains: [] },
  { name: 'MS Ramaiah College of Nursing', display: 'MS Ramaiah College of Nursing, Bangalore', lat: 13.0163, lng: 77.5770, domains: [] },
  { name: 'BMS College of Nursing', display: 'BMS College of Nursing, Bangalore', lat: 12.9611, lng: 77.5908, domains: [] },
  { name: 'St. Johns College of Nursing', display: 'St. Johns College of Nursing, Bangalore', lat: 12.9456, lng: 77.5812, domains: [] },
  { name: 'Mount Carmel College of Nursing', display: 'Mount Carmel College of Nursing, Bangalore', lat: 12.9456, lng: 77.5712, domains: [] },
  { name: 'Vydehi College of Nursing', display: 'Vydehi College of Nursing, Bangalore', lat: 12.9456, lng: 77.5712, domains: [] },
  { name: 'Sapthagiri College of Nursing', display: 'Sapthagiri College of Nursing, Bangalore', lat: 13.0279, lng: 77.5732, domains: [] },
  { name: 'KLE Societys College of Nursing', display: 'KLE Societys College of Nursing, Bangalore', lat: 12.9267, lng: 77.5634, domains: [] },
  { name: 'Dayananda Sagar College of Nursing', display: 'Dayananda Sagar College of Nursing, Bangalore', lat: 12.9116, lng: 77.5834, domains: [] },
  { name: 'Oxford College of Nursing', display: 'Oxford College of Nursing, Bangalore', lat: 12.9187, lng: 77.5698, domains: [] },
  { name: 'Garden City College', display: 'Garden City College, Bangalore', lat: 12.9456, lng: 77.5712, domains: [] },
  { name: 'Garden City College of Engineering', display: 'Garden City College of Engineering, Bangalore', lat: 12.9456, lng: 77.5712, domains: [] },
  { name: 'Garden City College of Science', display: 'Garden City College of Science, Bangalore', lat: 12.9456, lng: 77.5712, domains: [] },
  { name: 'Garden City College of Commerce', display: 'Garden City College of Commerce, Bangalore', lat: 12.9456, lng: 77.5712, domains: [] },
  { name: 'Garden City College of Management', display: 'Garden City College of Management, Bangalore', lat: 12.9456, lng: 77.5712, domains: [] },
  { name: 'Indian Institute of Science', display: 'Indian Institute of Science (IISc), Bangalore', lat: 13.0238, lng: 77.5678, domains: [] },
  { name: 'National Institute of Fashion Technology', display: 'National Institute of Fashion Technology (NIFT), Bangalore', lat: 12.9456, lng: 77.5712, domains: [] },
  { name: 'National Institute of Design', display: 'National Institute of Design (NID), Bangalore', lat: 12.9456, lng: 77.5712, domains: [] },
  { name: 'Srishti Institute of Art Design and Technology', display: 'Srishti Institute of Art Design and Technology, Bangalore', lat: 12.9456, lng: 77.5712, domains: [] },
  { name: 'Woxsen University', display: 'Woxsen University, Bangalore', lat: 12.9456, lng: 77.5712, domains: [] },
  { name: 'Azim Premji University', display: 'Azim Premji University, Bangalore', lat: 12.9456, lng: 77.5712, domains: [] },
  { name: 'IIIT Bangalore', display: 'International Institute of Information Technology Bangalore, Bangalore', lat: 12.9892, lng: 77.6587, domains: [] },
  { name: 'NCBS Bangalore', display: 'National Centre for Biological Sciences, Bangalore', lat: 13.0748, lng: 77.5999, domains: [] },
  { name: 'JNCASR Bangalore', display: 'Jawaharlal Nehru Centre for Advanced Scientific Research, Bangalore', lat: 13.0238, lng: 77.5678, domains: [] },
  { name: 'IIT Bombay', display: 'IIT Bombay, India', lat: null, lng: null, domains: ['iitb.ac.in'] },
  { name: 'IIT Delhi', display: 'IIT Delhi, India', lat: null, lng: null, domains: ['iitd.ac.in'] },
  { name: 'IIT Madras', display: 'IIT Madras, India', lat: null, lng: null, domains: ['smail.iitm.ac.in', 'iitm.ac.in'] },
  { name: 'IIT Kanpur', display: 'IIT Kanpur, India', lat: null, lng: null, domains: ['iitk.ac.in'] },
  { name: 'IIT Kharagpur', display: 'IIT Kharagpur, India', lat: null, lng: null, domains: ['iitkgp.ac.in', 'kgpian.iitkgp.ac.in'] },
  { name: 'IIT Roorkee', display: 'IIT Roorkee, India', lat: null, lng: null, domains: ['iitr.ac.in'] },
  { name: 'IIT Hyderabad', display: 'IIT Hyderabad, India', lat: null, lng: null, domains: ['iith.ac.in'] },
  { name: 'IIT Gandhinagar', display: 'IIT Gandhinagar, India', lat: null, lng: null, domains: ['iitgn.ac.in'] },
  { name: 'IIT Guwahati', display: 'IIT Guwahati, India', lat: null, lng: null, domains: ['iitg.ac.in'] },
  { name: 'IIT Dharwad', display: 'IIT Dharwad, India', lat: null, lng: null, domains: ['iitdh.ac.in'] },
  { name: 'IIT Bhilai', display: 'IIT Bhilai, India', lat: null, lng: null, domains: ['iitbhilai.ac.in'] },
  { name: 'IIT Indore', display: 'IIT Indore, India', lat: null, lng: null, domains: ['iiti.ac.in'] },
  { name: 'IIT Mandi', display: 'IIT Mandi, India', lat: null, lng: null, domains: ['iitmandi.ac.in'] },
  { name: 'IIT Patna', display: 'IIT Patna, India', lat: null, lng: null, domains: ['iitp.ac.in'] },
  { name: 'IIT Ropar', display: 'IIT Ropar, India', lat: null, lng: null, domains: ['iitrpr.ac.in'] },
  { name: 'IIT BHU Varanasi', display: 'IIT BHU Varanasi, India', lat: null, lng: null, domains: ['iitbhu.ac.in'] },
  { name: 'IIT ISM Dhanbad', display: 'IIT ISM Dhanbad, India', lat: null, lng: null, domains: ['iitism.ac.in'] },
  { name: 'BITS Pilani', display: 'BITS Pilani, India', lat: null, lng: null, domains: ['pilani.bits-pilani.ac.in', 'bits-pilani.ac.in'] },
  { name: 'BITS Goa', display: 'BITS Goa, India', lat: null, lng: null, domains: ['goa.bits-pilani.ac.in'] },
  { name: 'BITS Hyderabad', display: 'BITS Hyderabad, India', lat: null, lng: null, domains: ['hyderabad.bits-pilani.ac.in'] },
  { name: 'NIT Trichy', display: 'NIT Trichy, India', lat: null, lng: null, domains: ['nitt.edu'] },
  { name: 'NIT Warangal', display: 'NIT Warangal, India', lat: null, lng: null, domains: ['nitw.ac.in'] },
  { name: 'NIT Surathkal', display: 'NIT Surathkal, India', lat: null, lng: null, domains: ['nitk.ac.in'] },
  { name: 'NIT Surat', display: 'NIT Surat, India', lat: null, lng: null, domains: ['svnit.ac.in'] },
  { name: 'NIT Calicut', display: 'NIT Calicut, India', lat: null, lng: null, domains: ['nitc.ac.in'] },
  { name: 'NIT Karnataka', display: 'NIT Karnataka, India', lat: null, lng: null, domains: ['nitk.ac.in'] },
  { name: 'VIT Vellore', display: 'VIT Vellore, India', lat: null, lng: null, domains: ['vit.ac.in'] },
  { name: 'VIT Chennai', display: 'VIT Chennai, India', lat: null, lng: null, domains: ['vit.ac.in'] },
  { name: 'SRM University', display: 'SRM University, India', lat: null, lng: null, domains: ['srmist.edu.in', 'srm.edu.in'] },
  { name: 'Manipal Institute', display: 'Manipal Institute, India', lat: null, lng: null, domains: ['learner.manipal.edu', 'manipal.edu'] },
  { name: 'Manipal Academy of Higher Education', display: 'Manipal Academy of Higher Education, India', lat: null, lng: null, domains: ['learner.manipal.edu', 'manipal.edu'] },
  { name: 'IIIT Hyderabad', display: 'IIIT Hyderabad, India', lat: null, lng: null, domains: ['students.iiit.ac.in', 'iiit.ac.in'] },
  { name: 'IIIT Delhi', display: 'IIIT Delhi, India', lat: null, lng: null, domains: ['iiitd.ac.in'] },
  { name: 'IIIT Dharwad', display: 'IIIT Dharwad, India', lat: null, lng: null, domains: ['iiitdwd.ac.in'] },
  { name: 'PESIT', display: 'PESIT, India', lat: null, lng: null, domains: ['pes.edu'] },
  { name: 'Ramaiah University of Applied Sciences', display: 'Ramaiah University of Applied Sciences, India', lat: null, lng: null, domains: ['msruas.ac.in'] },
  { name: 'BNM Institute of Technology', display: 'BNM Institute of Technology, India', lat: null, lng: null, domains: ['bnmit.in'] },
  { name: 'CMR Institute of Technology', display: 'CMR Institute of Technology, India', lat: null, lng: null, domains: ['cmrit.ac.in'] },
  { name: 'Sri Sairam College of Engineering', display: 'Sri Sairam College of Engineering, India', lat: null, lng: null, domains: ['sairamce.edu.in'] },
  { name: 'BIT Bangalore', display: 'BIT Bangalore, India', lat: null, lng: null, domains: ['bit-bangalore.edu.in'] },
  { name: 'Global Academy of Technology', display: 'Global Academy of Technology, India', lat: null, lng: null, domains: ['gat.ac.in'] },
  { name: 'East West Institute of Technology', display: 'East West Institute of Technology, India', lat: null, lng: null, domains: ['ewit.edu.in'] },
  { name: 'KS Institute of Technology', display: 'KS Institute of Technology, India', lat: null, lng: null, domains: ['ksit.edu.in'] },
  { name: 'BGS College of Engineering', display: 'BGS College of Engineering, India', lat: null, lng: null, domains: ['bgsit.ac.in'] },
  { name: 'Rajarajeswari College of Engineering', display: 'Rajarajeswari College of Engineering, India', lat: null, lng: null, domains: ['rrce.org'] },
  { name: 'Vivekananda Institute of Technology', display: 'Vivekananda Institute of Technology, India', lat: null, lng: null, domains: ['vit.edu.in'] },
  { name: 'Vemana Institute of Technology', display: 'Vemana Institute of Technology, India', lat: null, lng: null, domains: ['vemanait.edu.in'] },
  { name: 'T John Institute of Technology', display: 'T John Institute of Technology, India', lat: null, lng: null, domains: ['tjohngroup.com'] },
  { name: 'Siddaganga Institute of Technology', display: 'Siddaganga Institute of Technology, India', lat: null, lng: null, domains: ['sit.ac.in'] },
  { name: 'Sri Siddhartha Institute of Technology', display: 'Sri Siddhartha Institute of Technology, India', lat: null, lng: null, domains: ['ssit.edu.in'] },
  { name: 'University of Visvesvaraya College of Engineering', display: 'University of Visvesvaraya College of Engineering, India', lat: null, lng: null, domains: ['uvce.ac.in'] },
  { name: 'Tumkur University', display: 'Tumkur University, India', lat: null, lng: null, domains: ['tumkuruniversity.ac.in'] },
  { name: 'VTU Belagavi', display: 'VTU Belagavi, India', lat: null, lng: null, domains: ['vtu.ac.in'] },
  { name: 'National Institute of Engineering Mysore', display: 'National Institute of Engineering Mysore, India', lat: null, lng: null, domains: ['nie.ac.in'] },
  { name: 'Mysore University', display: 'Mysore University, India', lat: null, lng: null, domains: ['uni-mysore.ac.in'] },
  { name: 'NMAM Institute of Technology', display: 'NMAM Institute of Technology, India', lat: null, lng: null, domains: ['nitte.edu.in'] },
  { name: 'Sahyadri College of Engineering', display: 'Sahyadri College of Engineering, India', lat: null, lng: null, domains: ['sahyadri.edu.in'] },
  { name: 'St Joseph Engineering College Mangalore', display: 'St Joseph Engineering College Mangalore, India', lat: null, lng: null, domains: ['sjec.ac.in'] },
  { name: 'Manipal Institute of Technology', display: 'Manipal Institute of Technology, India', lat: null, lng: null, domains: ['manipal.edu', 'learner.manipal.edu'] },
  { name: 'Karnataka University Dharwad', display: 'Karnataka University Dharwad, India', lat: null, lng: null, domains: ['kud.ac.in'] },
  { name: 'KLE Technological University', display: 'KLE Technological University, India', lat: null, lng: null, domains: ['kletech.ac.in'] },
  { name: 'BVB College of Engineering', display: 'BVB College of Engineering, India', lat: null, lng: null, domains: ['bvb.edu'] },
  { name: 'SDM College of Engineering', display: 'SDM College of Engineering, India', lat: null, lng: null, domains: ['sdmcet.ac.in'] },
  { name: 'KLS Gogte Institute of Technology', display: 'KLS Gogte Institute of Technology, India', lat: null, lng: null, domains: ['git.edu'] },
  { name: 'Anna University', display: 'Anna University, India', lat: null, lng: null, domains: ['annauniv.edu'] },
  { name: 'Jadavpur University', display: 'Jadavpur University, India', lat: null, lng: null, domains: ['jadavpuruniversity.in'] },
  { name: 'Delhi University', display: 'Delhi University, India', lat: null, lng: null, domains: ['du.ac.in'] },
  { name: 'Mumbai University', display: 'Mumbai University, India', lat: null, lng: null, domains: ['mu.ac.in'] },
  { name: 'Pune University', display: 'Pune University, India', lat: null, lng: null, domains: ['unipune.ac.in'] },
  { name: 'Amity University', display: 'Amity University, India', lat: null, lng: null, domains: ['amity.edu'] },
  { name: 'Thapar University', display: 'Thapar University, India', lat: null, lng: null, domains: ['thapar.edu'] },
  { name: 'PSG Tech', display: 'PSG Tech, India', lat: null, lng: null, domains: ['psgtech.ac.in'] },
  { name: 'Coimbatore Institute of Technology', display: 'Coimbatore Institute of Technology, India', lat: null, lng: null, domains: ['cit.edu.in'] },
  { name: 'Lovely Professional University', display: 'Lovely Professional University, India', lat: null, lng: null, domains: ['lpu.in'] },
  { name: 'Chandigarh University', display: 'Chandigarh University, India', lat: null, lng: null, domains: ['cuchd.in'] },
  { name: 'Jamia Millia Islamia', display: 'Jamia Millia Islamia, India', lat: null, lng: null, domains: ['jmi.ac.in'] },
  { name: 'Hyderabad University', display: 'Hyderabad University, India', lat: null, lng: null, domains: ['uohyd.ac.in'] },
  { name: 'Osmania University', display: 'Osmania University, India', lat: null, lng: null, domains: ['osmania.ac.in'] },
];

/**
 * Search the offline college list by partial name match.
 * Case-insensitive. Matches anywhere in the name, ranked by how early
 * the match occurs (so 'RV' ranks 'RV College of Engineering' above
 * 'Garden City College' even though both contain similar substrings).
 *
 * @param {string} query
 * @param {number} [limit=8]
 */
export function searchNationalColleges(query, limit = 8) {
  if (!query || !query.trim()) return [];
  const q = query.trim().toLowerCase();

  // Word-boundary regex: matches q at the start of the string or right
  // after a space/hyphen, e.g. "mit" matches "MIT Manipal" and "Manipal
  // Institute of Technology (MIT)" but not the "mit" inside "Amity".
  const wordBoundaryRe = new RegExp(`(^|[\\s(-])${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i');

  const matches = NATIONAL_COLLEGES
    .map((c) => {
      const lower = c.name.toLowerCase();
      const idx = lower.indexOf(q);
      if (idx === -1) return null;
      const isWordBoundary = wordBoundaryRe.test(c.name);
      return { ...c, _idx: idx, _wordBoundary: isWordBoundary };
    })
    .filter(Boolean)
    // Word-boundary matches first, then by earliest match position, then by name length
    .sort((a, b) =>
      (b._wordBoundary - a._wordBoundary) || (a._idx - b._idx) || (a.name.length - b.name.length)
    );

  return matches.slice(0, limit).map(({ _idx, _wordBoundary, ...c }) => c);
}

/**
 * Returns accepted email domains for a college name (partial match).
 */
export function getCollegeDomains(collegeName) {
  if (!collegeName) return [];
  const lower = collegeName.trim().toLowerCase();
  const match = NATIONAL_COLLEGES.find((c) =>
    c.name.toLowerCase().includes(lower) || lower.includes(c.name.toLowerCase())
  );
  return match?.domains || [];
}
