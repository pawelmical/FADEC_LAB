package body Fadec_Controller is
   Active : Lesson := Fuel;
   Aborted, Disagreement : Boolean := False;

   procedure Select_Lesson (Item : Lesson) is
   begin
      Active := Item;
      Aborted := False;
      Disagreement := False;
   end Select_Lesson;

   function Clamp (Value, Low, High : Float) return Float is
     (Float'Min (High, Float'Max (Low, Value)));

   function Fuel_Only (Value : Float) return Outputs is
     ((Value, False, False));

   function Run_Fuel (Sample : Inputs; Target : Float) return Outputs is
     (Fuel_Only (Clamp (Clamp (Target, 0.22, 1.22),
                       Sample.Fuel_Applied - 0.50 * Sample.Dt,
                       Sample.Fuel_Applied + 0.25 * Sample.Dt)));

   function Step (Sample : Inputs) return Outputs is
      Target_N1, Error, N2, Ceiling : Float;
   begin
      if Active = Start and then Sample.Current_Mode = Starting then
         if not Sample.N2_A_Valid or else Sample.EGT >= 650.0
           or else Sample.Start_S >= 9.0
         then
            Aborted := True;
         end if;
         if Aborted then
            return Fuel_Only (0.0);
         elsif Sample.N2_A < 20.0 then
            return (0.0, True, False);
         else
            return (0.22, True, True);
         end if;
      elsif Sample.Current_Mode /= Running then
         return Fuel_Only (0.0);
      end if;

      case Active is
         when Fuel | Start =>
            return Run_Fuel (Sample, Sample.Fuel_Demand);
         when Feedback =>
            Target_N1 := 27.0 + 71.0 * Sample.Throttle;
            Error := Target_N1 - Sample.N1;
            return Run_Fuel (Sample, Sample.Fuel_Demand + 0.028 * Error);
         when Sensors =>
            if (not Sample.N2_A_Valid and not Sample.N2_B_Valid)
              or else (Sample.N2_A_Valid and then Sample.N2_B_Valid
                       and then abs (Sample.N2_A - Sample.N2_B) >= 4.0)
            then
               Disagreement := True;
            end if;
            N2 := (if Sample.N2_A_Valid then Sample.N2_A else Sample.N2_B);
            Ceiling := (if Disagreement then 0.45
                        else 1.22 - 0.07 * Float'Max (0.0, N2 - 92.0));
            return Run_Fuel (Sample, Float'Min (Sample.Fuel_Demand, Ceiling));
      end case;
   end Step;
end Fadec_Controller;
